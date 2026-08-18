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
 * 串行下载单篇长文
 */
async function downloadSingleArticle(page, candidate, downloadedIds) {
  const targetUrl = candidate.url;
  console.log(`\n📥 [串行下载] 正在抓取: ${targetUrl} [${candidate.lang} | ${candidate.category}]`);

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
  await page.waitForTimeout(4000);

  // 1. 防御重定向与无效页
  const pageUrl = page.url();
  if (pageUrl.includes('/explore') || pageUrl.includes('/home')) {
    console.warn(`⚠️ [跳过无效链接] 目标链接已失效或被重定向至探索页: ${targetUrl}`);
    return null;
  }

  // 2. 如果是 status 页面，检查是否跳转至 article
  let currentUrl = targetUrl;
  if (targetUrl.includes('/status/')) {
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
      await page.waitForTimeout(4000);
      currentUrl = articleLink;
    }
  }

  // 3. 点击“显示原文”
  try {
    const origBtn = page.locator('button:has-text("显示原文"), span:has-text("显示原文")').first();
    if (await origBtn.count() > 0) {
      await origBtn.click();
      await page.waitForTimeout(1000);
    }
  } catch (e) {}

  // 4. 18 阶渐进式滚动加载全量 DOM
  for (let s = 0; s < 18; s++) {
    await page.evaluate(() => window.scrollBy(0, 1200));
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1000);

  // 5. 展开推文中的“显示更多”
  try {
    const showMoreBtns = page.locator('button:has-text("显示更多"), span:has-text("显示更多"), button:has-text("Show more"), span:has-text("Show more")');
    const count = await showMoreBtns.count();
    for (let i = 0; i < count; i++) {
      await showMoreBtns.nth(i).click().catch(() => {});
    }
    if (count > 0) await page.waitForTimeout(1500);
  } catch (e) {}

  // 6. 提取 DOM
  const parsed = await page.evaluate(() => {
    try {
      const titleEl = document.querySelector('[data-testid="twitter-article-title"]');
      let rawTitle = titleEl ? titleEl.innerText.trim() : document.title.replace(/ \/ X$/, '').trim();

      if (rawTitle === '探索' || rawTitle === '主页' || rawTitle === 'Explore') {
        return { isExploreRedirect: true };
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
      const container = editor || document.querySelector('article') || document.body;
      const children = Array.from(container.children);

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

        const tweetEl = el.querySelector('[data-testid="tweet"]') || (el.querySelector('a[href*="/status/"]') && (el.querySelector('[data-testid="tweetText"]') || className.includes('section') || tag === 'SECTION'));
        let tweetData = null;

        const allImgTags = Array.from(el.querySelectorAll('img')).map(img => img.src).filter(Boolean);
        const bgElements = Array.from(el.querySelectorAll('[style*="background-image"], [style*="url("]'));
        const bgUrls = bgElements.map(bgEl => {
          const s = bgEl.getAttribute('style') || '';
          const m = s.match(/url\(["']?(https:\/\/pbs\.twimg\.com\/[^"']+)["']?\)/);
          return m ? m[1] : null;
        }).filter(Boolean);

        const videoTags = Array.from(el.querySelectorAll('video'));
        const videoPosters = videoTags.map(v => v.poster).filter(Boolean);
        const allMedia = [...new Set([...allImgTags, ...bgUrls, ...videoPosters])].filter(url => 
          !url.includes('profile_images') && !url.includes('emoji') && !url.includes('svg') && !url.includes('name=240x240') && !url.includes('name=360x360')
        );

        if (tweetEl) {
          const tweetUserEl = el.querySelector('[data-testid="User-Name"]');
          const tweetTextEl = el.querySelector('[data-testid="tweetText"]');
          const timeEl = el.querySelector('time');
          const statusLinkEl = Array.from(el.querySelectorAll('a')).find(a => a.href.includes('/status/'));

          let tweetText = tweetTextEl ? tweetTextEl.innerText.trim() : '';
          let tAuthor = 'Creator';
          let tHandle = '';
          if (tweetUserEl) {
            const rawU = tweetUserEl.innerText.split('\n');
            tAuthor = rawU[0] || 'Creator';
            tHandle = rawU.find(s => s.startsWith('@')) || '';
          }

          tweetData = {
            author: tAuthor,
            handle: tHandle,
            text: tweetText,
            url: statusLinkEl ? statusLinkEl.href : '',
            time: timeEl ? (timeEl.getAttribute('datetime') || timeEl.innerText.trim()).split('T')[0] : '',
            media: allMedia
          };
        }

        const formattedText = getFormattedMarkdown(el).trim();
        const isNumberedSubhead = /^\d+\.\s+[A-Z\u4e00-\u9fa5\u3040-\u30ff]/.test(rawText) && rawText.length < 80;
        const isPromptBlock = rawText.startsWith('Main subject:') || rawText.startsWith('Location:') || rawText.startsWith('Visual Style:') || rawText.startsWith('[0-8s]') || rawText.startsWith('Edit @Video') || rawText.startsWith('@Image 1');

        blocks.push({
          index: i,
          tag,
          isDivider,
          isH1, isH2, isH3,
          isUl, isOl, listItems,
          isNumberedSubhead,
          isPromptBlock,
          isTweet: !!tweetData,
          tweetData,
          isPlainMedia: !tweetData && allMedia.length > 0,
          media: allMedia,
          rawText,
          formattedText
        });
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
  });

  if (parsed.isExploreRedirect || !parsed.blocks || parsed.blocks.length < 2) {
    console.warn(`⚠️ [跳过无效/截断页面] 页面内容异常: ${targetUrl}`);
    return null;
  }

  // 判断语言
  let sampleText = (parsed.blocks || []).map(b => b.rawText).join(' ');
  const zhCount = (sampleText.match(/[\u4e00-\u9fa5]/g) || []).length;
  const jaCount = (sampleText.match(/[\u3040-\u30ff]/g) || []).length;
  
  let language = '英文';
  if (jaCount > 30) language = '日文';
  else if (zhCount > 100) language = '中文';

  return {
    rawTitle: parsed.rawTitle,
    author: parsed.author,
    handle: parsed.handle,
    sourceUrl: currentUrl,
    topCover: parsed.topCover,
    language,
    blocks: parsed.blocks || [],
    authorComments: parsed.authorComments || []
  };
}

/**
 * 组装高保真原文 Markdown
 */
function assembleRawMarkdown(data, nextId, categoryName) {
  const { rawTitle, author, handle, sourceUrl, topCover, language, blocks, authorComments } = data;

  // 完整保留真实标题，仅清洗换行与多余空格，严禁截断
  let refinedTitle = rawTitle.replace(/[\r\n]+/g, ' ').trim();
  if (refinedTitle.startsWith('http')) {
    refinedTitle = 'AI 工作流实战指南';
  }

  const mdLines = [];
  mdLines.push('---');
  mdLines.push(`id: "${nextId}"`);
  mdLines.push(`title: "${refinedTitle}"`);
  mdLines.push(`author: "${author}"`);
  mdLines.push(`source_url: "${sourceUrl}"`);
  mdLines.push(`category: "${categoryName}"`);
  mdLines.push(`language: "${language} (原文待审)"`);
  mdLines.push(`created_at: "${new Date().toISOString().split('T')[0]}"`);
  mdLines.push(`summary: "${refinedTitle}：实战操作与核心工作流完整原文"`);
  mdLines.push('---');
  mdLines.push('');
  mdLines.push(`# [${nextId}] ${refinedTitle}`);
  mdLines.push('');
  mdLines.push(`**作者**: ${author} (${handle || '@Creator'}) | **原文链接**: [查看 X 原始长文](${sourceUrl}) | **分类**: \`${categoryName}\` | **状态**: \`原文已完整下载，待人工审阅翻译\``);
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
    } else if (b.isH3 || b.isNumberedSubhead) {
      mdLines.push(`### ${b.rawText}`);
      mdLines.push('');
    } else if (b.isUl) {
      for (const item of b.listItems) {
        mdLines.push(`* ${item}`);
      }
      mdLines.push('');
    } else if (b.isOl) {
      for (let idx = 0; idx < b.listItems.length; idx++) {
        mdLines.push(`${idx + 1}. ${b.listItems[idx]}`);
      }
      mdLines.push('');
    } else if (b.isTweet && b.tweetData) {
      const t = b.tweetData;
      mdLines.push(`> 🐦 **嵌入推文引用** · **[${t.author || 'Creator'} (${t.handle || '@X'})](${t.url})** · ${t.time || '2026-08-18'}`);
      mdLines.push('>');

      const tweetLines = t.text.split('\n');
      for (const tl of tweetLines) {
        if (tl.trim()) mdLines.push(`> ${tl}`);
        else mdLines.push('>');
      }

      if (t.media && t.media.length > 0) {
        mdLines.push('>');
        for (const img of t.media) {
          mdLines.push(`> [![🎬 视频演示 / 示例配图](${img})](${t.url || '#'})`);
        }
      }

      if (t.url) {
        mdLines.push('>');
        mdLines.push(`> [▶️ 点击在 X 上播放完整 30 秒 4K 视频演示](${t.url})`);
      }
      mdLines.push('');
    } else if (b.isPlainMedia) {
      for (const img of b.media) {
        mdLines.push(`[![🎬 视频演示](${img})](${sourceUrl})`);
      }
      mdLines.push('');
      if (b.isPromptBlock) {
        mdLines.push('```text');
        mdLines.push(b.rawText);
        mdLines.push('```');
        mdLines.push('');
      }
    } else if (b.isPromptBlock) {
      mdLines.push('```text');
      mdLines.push(b.rawText);
      mdLines.push('```');
      mdLines.push('');
    } else if (b.rawText && !b.rawText.includes('帖子不可用')) {
      let txt = b.formattedText || b.rawText;
      txt = txt.replace(/<([a-zA-Z\s]+)>/g, '`<$1>`');
      txt = txt.replace(/\*{3,}/g, '**');
      mdLines.push(txt);
      mdLines.push('');
    }
  }

  if (authorComments && authorComments.length > 0) {
    mdLines.push('---');
    mdLines.push('');
    mdLines.push('## 💬 附录：作者在评论区核心补充与实操参数');
    mdLines.push('');
    for (let cIdx = 0; cIdx < authorComments.length; cIdx++) {
      mdLines.push(`> 💡 **作者补充 ${cIdx + 1}**：`);
      mdLines.push(`> ${authorComments[cIdx].replace(/\n/g, '\n> ')}`);
      mdLines.push('');
    }
  }

  return {
    refinedTitle,
    content: mdLines.join('\n')
  };
}

/**
 * 节点 2 顺序串行执行主入口
 */
export async function runStage2SequentialDownload() {
  console.log('====================================================');
  console.log('📥 [节点 2] X 工作流长文串行逐篇下载与评论区整合系统');
  console.log('====================================================');

  if (!fs.existsSync(STAGE1_INPUT_FILE)) {
    throw new Error(`找不到暂存清单: ${STAGE1_INPUT_FILE}`);
  }

  const stage1Data = JSON.parse(fs.readFileSync(STAGE1_INPUT_FILE, 'utf8'));
  const candidates = stage1Data.candidates || [];

  const downloadedIds = getDownloadedEntityIds();

  // 当前最大编号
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
  runStage2SequentialDownload()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Fatal error in stage 2:', err);
      process.exit(1);
    });
}
