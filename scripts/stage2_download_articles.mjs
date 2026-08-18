import fs from 'node:fs';
import path from 'node:path';
import pkg from 'file:///E:/projectHome/media-cli/grok/cli/node_modules/playwright-core/index.js';
const { chromium } = pkg;
import { updateWorkflowsIndex } from 'file:///G:/x-expert/tools/update_workflows_index.mjs';

const CDP_URL = 'http://127.0.0.1:9221';
const WORKFLOWS_DIR = 'G:/x-expert/workflows-doc';
const ARTICLES_DIR = path.join(WORKFLOWS_DIR, 'articles');
const STAGE1_INPUT_FILE = path.join(WORKFLOWS_DIR, 'staged_candidates.json');
const STAGE2_OUTPUT_FILE = path.join(WORKFLOWS_DIR, 'staged_downloaded.json');

/**
 * 赛道映射
 */
function getCategoryDisplayName(cat) {
  if (cat === 'create' || cat === '创作') return '🎬 视频与制片';
  if (cat === 'monetize' || cat === '变现') return '💰 商业与变现';
  return '🤖 Agent 与工作流';
}

/**
 * 生成 slug
 */
function generateSlug(title) {
  const pinyin = title
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 30);
  return pinyin || 'workflow';
}

/**
 * 获取现有库与当前批次中已存在的全部 ID
 */
function getDownloadedEntityIds() {
  const ids = new Set();
  if (fs.existsSync(ARTICLES_DIR)) {
    const files = fs.readdirSync(ARTICLES_DIR).filter(f => f.startsWith('wf-') && f.endsWith('.md'));
    for (const f of files) {
      const content = fs.readFileSync(path.join(ARTICLES_DIR, f), 'utf8');
      const urlM = content.match(/source_url:\s*"([^"]+)"/);
      if (urlM) {
        ids.add(urlM[1].trim());
        const idM = urlM[1].match(/(?:article|status)\/(\d+)/);
        if (idM) ids.add(idM[1]);
      }
    }
  }
  return ids;
}

/**
 * 串行下载单篇长文或实战 Thread
 */
async function downloadSingleArticle(page, candidate, downloadedIds) {
  const targetUrl = candidate.url;
  console.log(`\n📥 [串行下载] 正在抓取: ${targetUrl} [${candidate.lang} | ${candidate.category}]`);

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
  await page.waitForTimeout(3000);

  // 1. 防御重定向与无效页
  const pageUrl = page.url();
  if (pageUrl.includes('/explore') || pageUrl.includes('/home')) {
    console.warn(`⚠️ [跳过无效链接] 目标链接已失效或被重定向至探索页: ${targetUrl}`);
    return null;
  }

  // 2. 如果是 status 页面，检查是否嵌入了 article 链接
  let currentUrl = targetUrl;
  let isDirectArticle = targetUrl.includes('/article/');

  if (!isDirectArticle && targetUrl.includes('/status/')) {
    const articleLink = await page.evaluate(() => {
      const a = document.querySelector('a[href*="/article/"]');
      return a ? a.href : null;
    });
    if (articleLink) {
      const artIdMatch = articleLink.match(/\/article\/(\d+)/);
      if (artIdMatch && downloadedIds.has(artIdMatch[1])) {
        console.log(`⏩ [排重跳过] 嵌入的长文 ID [${artIdMatch[1]}] 已在库中下载过，跳过重复抓取。`);
        return null;
      }
      console.log(`↪️ 发现嵌入长文链接，跳转至长文详情页: ${articleLink}`);
      await page.goto(articleLink, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await page.waitForTimeout(3000);
      currentUrl = articleLink;
      isDirectArticle = true;
    }
  }

  // 3. 点击“显示原文”与展开全部“显示更多”
  await page.evaluate(() => {
    try {
      const candidates = Array.from(document.querySelectorAll('button, span, div'));
      for (const el of candidates) {
        const t = (el.innerText || '').trim();
        if (t === '显示原文' || t === '显示更多' || t === 'Show more' || t === 'Show this thread' || t === '显示此主题') {
          el.click();
        }
      }
    } catch(e) {}
  });
  await page.waitForTimeout(1000);

  // 4. 18 阶渐进式滚动加载全量 DOM
  for (let s = 0; s < 12; s++) {
    await page.evaluate(() => window.scrollBy(0, 1200));
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);

  // 5. 提取 DOM
  const parsed = await page.evaluate((fallbackTitle) => {
    try {
      const titleEl = document.querySelector('[data-testid="twitter-article-title"]');
      let rawTitle = titleEl ? titleEl.innerText.trim() : '';

      // 如果是 status 推文，提取首推第一行作为标题
      if (!rawTitle) {
        const firstTweetTextEl = document.querySelector('[data-testid="tweetText"]');
        if (firstTweetTextEl) {
          const txt = firstTweetTextEl.innerText.trim();
          rawTitle = txt.split('\n')[0].replace(/[#@]/g, '').trim();
        }
      }
      if (!rawTitle || rawTitle.includes('探索') || rawTitle.includes('Explore') || rawTitle.startsWith('(1)')) {
        rawTitle = fallbackTitle || document.title.replace(/ \/ X$/, '').replace(/^\(\d+\)\s*/, '').trim();
      }

      const userEl = document.querySelector('[data-testid="User-Name"]');
      let author = 'Creator';
      let handle = '';
      if (userEl) {
        const lines = userEl.innerText.split('\n');
        author = lines[0] || 'Creator';
        handle = lines.find(s => s.startsWith('@')) || '';
      }

      const coverImg = document.querySelector('article > div:first-child img:not([src*="profile_images"]):not([src*="emoji"])') || document.querySelector('img[src*="pbs.twimg.com/media/"]');
      const topCover = coverImg ? coverImg.src : null;

      function getFormattedMarkdown(node) {
        if (!node) return '';
        if (node.nodeType === Node.TEXT_NODE) return node.textContent;
        if (node.nodeType !== Node.ELEMENT_NODE) return '';

        const tag = node.tagName.toLowerCase();
        if (tag === 'img' || tag === 'video' || tag === 'svg') return '';
        if (tag === 'br') return '\n';

        let inner = '';
        for (let i = 0; i < node.childNodes.length; i++) {
          inner += getFormattedMarkdown(node.childNodes[i]);
        }

        let isBold = false;
        let isItalic = false;
        try {
          const style = window.getComputedStyle(node);
          isBold = tag === 'strong' || tag === 'b' || style.fontWeight === 'bold' || parseInt(style.fontWeight, 10) >= 600;
          isItalic = tag === 'em' || tag === 'i' || style.fontStyle === 'italic';
        } catch(e) {}

        if (tag === 'a' && node.href && !node.href.startsWith('javascript:')) {
          const trimmed = inner.trim();
          if (!trimmed) return '';
          return ' [' + trimmed + '](' + node.href + ') ';
        }

        if (isBold && inner.trim()) {
          const leading = inner.match(/^\s*/)[0];
          const trailing = inner.match(/\s*$/)[0];
          return leading + '**' + inner.trim() + '**' + trailing;
        }

        if (isItalic && inner.trim()) {
          const leading = inner.match(/^\s*/)[0];
          const trailing = inner.match(/\s*$/)[0];
          return leading + '*' + inner.trim() + '*' + trailing;
        }

        return inner;
      }

      const editor = document.querySelector('[data-contents="true"]');
      const blocks = [];

      if (editor) {
        // Article 长文模式
        const children = Array.from(editor.children);
        for (let i = 0; i < children.length; i++) {
          const el = children[i];
          const tag = el.tagName;
          const className = el.className || '';
          const rawText = (el.innerText || '').trim();

          const isDivider = !!el.querySelector('[role="separator"]') || className.includes('divider');
          const isH1 = className.includes('header-one') || tag === 'H1' || !!el.querySelector('h1');
          const isH2 = className.includes('header-two') || tag === 'H2' || !!el.querySelector('h2');
          const isH3 = className.includes('header-three') || tag === 'H3' || !!el.querySelector('h3');

          const isUl = tag === 'UL' || className.includes('unorderedListItem') || className.includes('public-DraftStyleDefault-ul');
          const isOl = tag === 'OL' || className.includes('orderedListItem') || className.includes('public-DraftStyleDefault-ol');
          let listItems = [];
          if (isUl || isOl) {
            const liElements = Array.from(el.querySelectorAll('li'));
            listItems = liElements.map(li => getFormattedMarkdown(li).trim().replace(/\s+/g, ' ')).filter(Boolean);
          }

          const allImgTags = Array.from(el.querySelectorAll('img')).map(img => img.src).filter(Boolean);
          const videoTags = Array.from(el.querySelectorAll('video'));
          const videoPosters = videoTags.map(v => v.poster).filter(Boolean);
          const allMedia = [...new Set([...allImgTags, ...videoPosters])].filter(url => 
            !url.includes('profile_images') && !url.includes('emoji') && !url.includes('svg')
          );

          blocks.push({
            isDivider, isH1, isH2, isH3, isUl, isOl, listItems,
            isPlainMedia: allMedia.length > 0,
            media: allMedia,
            rawText,
            formattedText: getFormattedMarkdown(el).trim()
          });
        }
      } else {
        // Thread / 推文流模式
        const articles = Array.from(document.querySelectorAll('article'));
        const cleanHandle = handle.replace(/^@/, '').toLowerCase();

        for (const art of articles) {
          const uHead = art.querySelector('[data-testid="User-Name"]');
          const tTextEl = art.querySelector('[data-testid="tweetText"]');
          if (!tTextEl) continue;

          let isAuthor = true;
          if (cleanHandle && uHead) {
            isAuthor = (uHead.innerText || '').toLowerCase().includes(cleanHandle);
          }

          if (isAuthor) {
            const rawText = tTextEl.innerText.trim();
            const imgs = Array.from(art.querySelectorAll('img[src*="pbs.twimg.com/media/"]')).map(img => img.src);
            const videos = Array.from(art.querySelectorAll('video')).map(v => v.poster).filter(Boolean);
            const media = [...new Set([...imgs, ...videos])];

            blocks.push({
              isThreadNode: true,
              rawText,
              formattedText: getFormattedMarkdown(tTextEl).trim(),
              media
            });
          }
        }
      }

      // 提取作者在评论区的干货补充
      const allTweetCells = Array.from(document.querySelectorAll('[data-testid="cellInnerDiv"]'));
      const authorComments = [];

      for (const cell of allTweetCells) {
        const userHeader = cell.querySelector('[data-testid="User-Name"]');
        if (!userHeader) continue;
        const uText = userHeader.innerText || '';
        if (handle && uText.includes(handle)) {
          const tweetTextEl = cell.querySelector('[data-testid="tweetText"]');
          if (tweetTextEl) {
            const text = tweetTextEl.innerText.trim();
            if (text.length > 20 && !rawTitle.includes(text.slice(0, 15))) {
              authorComments.push(text);
            }
          }
        }
      }

      return {
        rawTitle,
        author,
        handle,
        topCover,
        blocks,
        authorComments: [...new Set(authorComments)].slice(0, 5)
      };
    } catch(e) {
      return { error: e.message };
    }
  }, candidate.title);

  if (!parsed || parsed.error || parsed.isExploreRedirect) {
    console.warn(`⚠️ [解析失败] 页面未包含有效内容:`, parsed?.error || '探索重定向');
    return null;
  }

  // 语言判定
  const fullRaw = parsed.blocks.map(b => b.rawText).join(' ');
  const hasChinese = /[\u4e00-\u9fa5]/.test(fullRaw);
  const hasJapanese = /[\u3040-\u30ff]/.test(fullRaw);
  let detectedLang = '中文';
  if (candidate.lang === 'ja' || hasJapanese) detectedLang = '日文';
  else if (candidate.lang === 'en' || (!hasChinese && !hasJapanese && fullRaw.length > 50)) detectedLang = '英文';

  return {
    ...parsed,
    sourceUrl: currentUrl,
    language: detectedLang
  };
}

/**
 * 组装干净的原始 Markdown
 */
function assembleRawMarkdown(extractedData, nextId, categoryName) {
  const { rawTitle, author, handle, sourceUrl, topCover, language, blocks, authorComments } = extractedData;

  const isNeedTranslation = language !== '中文';
  const displayLang = isNeedTranslation ? `${language} (原文待审)` : '中文 (原文待审)';
  const refinedTitle = rawTitle.replace(/[\r\n]+/g, ' ').trim();

  const mdLines = [];
  mdLines.push('---');
  mdLines.push(`id: "${nextId}"`);
  mdLines.push(`title: "${refinedTitle.replace(/"/g, '\\"')}"`);
  mdLines.push(`author: "${author}"`);
  mdLines.push(`source_url: "${sourceUrl}"`);
  mdLines.push(`category: "${categoryName}"`);
  mdLines.push(`language: "${displayLang}"`);
  mdLines.push(`created_at: "${new Date().toISOString().split('T')[0]}"`);
  mdLines.push(`summary: "${refinedTitle.replace(/"/g, '\\"')}：实战操作与核心工作流完整原文"`);
  mdLines.push('---');
  mdLines.push('');
  mdLines.push(`# [${nextId}] ${refinedTitle}`);
  mdLines.push('');
  mdLines.push(`> **作者**: ${author} (${handle || '@Creator'}) | **原文链接**: [查看 X 原始长文](${sourceUrl}) | **分类**: \`${categoryName}\` | **状态**: \`原文已完整下载，待人工审阅翻译\``);
  mdLines.push('');
  mdLines.push('---');
  mdLines.push('');

  if (topCover) {
    mdLines.push(`![文章封面](${topCover})`);
    mdLines.push('');
  }

  for (const b of blocks) {
    if (b.isDivider) {
      mdLines.push('---');
      mdLines.push('');
    } else if (b.isH1) {
      mdLines.push(`# ${b.rawText}`);
      mdLines.push('');
    } else if (b.isH2) {
      mdLines.push(`## ${b.rawText}`);
      mdLines.push('');
    } else if (b.isH3) {
      mdLines.push(`### ${b.rawText}`);
      mdLines.push('');
    } else if (b.isUl) {
      for (const item of b.listItems) mdLines.push(`* ${item}`);
      mdLines.push('');
    } else if (b.isOl) {
      for (let idx = 0; idx < b.listItems.length; idx++) mdLines.push(`${idx + 1}. ${b.listItems[idx]}`);
      mdLines.push('');
    } else if (b.media && b.media.length > 0) {
      for (const img of b.media) mdLines.push(`[![🎬 视频演示](${img})](${sourceUrl})`);
      mdLines.push('');
      if (b.rawText) {
        mdLines.push(b.formattedText || b.rawText);
        mdLines.push('');
      }
    } else if (b.rawText) {
      let txt = b.formattedText || b.rawText;
      txt = txt.replace(/<([a-zA-Z\s]+)>/g, '`<$1>`');
      mdLines.push(txt);
      mdLines.push('');
    }
  }

  if (authorComments && authorComments.length > 0) {
    mdLines.push('---');
    mdLines.push('');
    mdLines.push('## 💬 作者评论区重点补充');
    mdLines.push('');
    for (let cIdx = 0; cIdx < authorComments.length; cIdx++) {
      mdLines.push(`> 💡 **补充 [${cIdx + 1}]**：${authorComments[cIdx]}`);
      mdLines.push('>');
    }
    mdLines.push('');
  }

  return {
    refinedTitle,
    content: mdLines.join('\n')
  };
}

/**
 * 节点 2 总入口：串行下载
 */
export async function runStage2SequentialDownload(options = {}) {
  console.log('====================================================');
  console.log('📥 [节点 2] X 工作流长文串行逐篇下载与评论区整合系统');
  console.log('====================================================');

  if (!fs.existsSync(STAGE1_INPUT_FILE)) {
    console.warn(`找不到暂存清单: ${STAGE1_INPUT_FILE}`);
    return [];
  }

  const stage1Data = JSON.parse(fs.readFileSync(STAGE1_INPUT_FILE, 'utf8'));
  const candidates = Array.isArray(stage1Data) ? stage1Data : (stage1Data.candidates || []);
  const downloadedIds = getDownloadedEntityIds();

  const existingFiles = fs.existsSync(ARTICLES_DIR) ? fs.readdirSync(ARTICLES_DIR).filter(f => f.startsWith('wf-') && f.endsWith('.md')) : [];
  let maxId = 0;
  for (const f of existingFiles) {
    const idM = f.match(/^wf-(\d+)-/);
    if (idM) {
      const n = parseInt(idM[1], 10);
      if (n > maxId) maxId = n;
    }
  }

  console.log(`✓ 现有知识库已收录 ${existingFiles.length} 篇（最大编号: [${maxId}]）`);
  console.log(`✓ 候选池共有 ${candidates.length} 篇待处理链接，正在启动串行下载...\n`);

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();

  let currentId = maxId;
  const successRecords = [];

  try {
    for (let i = 0; i < candidates.length; i++) {
      const item = candidates[i];
      console.log(`----------------------------------------------------`);
      console.log(`▶ [${i + 1}/${candidates.length}] 处理: ${item.url} (${item.lang} | ${item.category})`);

      const idMatch = item.url.match(/(?:article|status)\/(\d+)/);
      if (idMatch && downloadedIds.has(idMatch[1])) {
        console.log(`⏩ [已收录跳过] 文章 ID [${idMatch[1]}] 已存在于库中。`);
        continue;
      }

      try {
        const extracted = await downloadSingleArticle(page, item, downloadedIds);
        if (!extracted) continue;

        currentId++;
        const formattedId = String(currentId).padStart(2, '0');
        const categoryName = getCategoryDisplayName(item.category);

        const { refinedTitle, content } = assembleRawMarkdown(extracted, formattedId, categoryName);
        const slug = generateSlug(refinedTitle);
        const filename = `wf-${formattedId}-${slug}.md`;
        const targetPath = path.join(ARTICLES_DIR, filename);

        fs.writeFileSync(targetPath, content, 'utf8');
        console.log(`✅ [落盘成功] [${formattedId}] ${refinedTitle} -> ${filename} (${content.length} 字符, 评论补充: ${extracted.authorComments.length}条)`);

        downloadedIds.add(item.url);
        downloadedIds.add(extracted.sourceUrl);
        if (idMatch) downloadedIds.add(idMatch[1]);
        const actualIdMatch = extracted.sourceUrl.match(/(?:article|status)\/(\d+)/);
        if (actualIdMatch) downloadedIds.add(actualIdMatch[1]);

        successRecords.push({
          id: formattedId,
          title: refinedTitle,
          url: item.url,
          actualUrl: extracted.sourceUrl,
          author: extracted.author,
          lang: extracted.language,
          category: categoryName,
          filename,
          charCount: content.length,
          authorCommentsCount: extracted.authorComments.length
        });
      } catch (err) {
        console.error(`❌ [下载异常] ${item.url}:`, err.message);
      }
    }
  } finally {
    await page.close();
  }

  // 刷新双索引
  console.log('\n🔄 正在刷新 workflows-doc 双索引...');
  try {
    updateWorkflowsIndex();
  } catch (e) {
    console.warn('⚠️ 索引更新提示:', e.message);
  }

  console.log('\n====================================================');
  console.log(`🎉 [节点 2 串行下载全部完成] 本次成功下载入库 ${successRecords.length} 篇高质量长文！`);
  console.log('====================================================');

  return successRecords;
}

if (process.argv[1]?.endsWith('stage2_download_articles.mjs')) {
  runStage2SequentialDownload().catch(console.error);
}
