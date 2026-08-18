import fs from 'node:fs';
import path from 'node:path';
import { execFile, execSync } from 'node:child_process';
import pkg from 'file:///E:/projectHome/media-cli/grok/cli/node_modules/playwright-core/index.js';
const { chromium } = pkg;

const CDP_URL = 'http://127.0.0.1:9221';
const WORKFLOWS_DIR = 'G:/x-expert/workflows-doc';
const ARTICLES_DIR = path.join(WORKFLOWS_DIR, 'articles');
const STAGE1_OUTPUT_FILE = path.join(WORKFLOWS_DIR, 'staged_candidates.json');

/**
 * 6 组提示词配置矩阵
 */
export const PROMPT_MATRIX = [
  { id: 'zh-create', lang: 'zh', langName: '中文区', category: 'create', catName: '创作', prompt: '请帮我列出24小时内（包含【中文区】）x上最热门的5条【创作】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { id: 'zh-monetize', lang: 'zh', langName: '中文区', category: 'monetize', catName: '变现', prompt: '请帮我列出24小时内（包含【中文区】）x上最热门的5条【变现】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { id: 'en-create', lang: 'en', langName: '英文区', category: 'create', catName: '创作', prompt: '请帮我列出24小时内（包含【英文区】）x上最热门的5条【创作】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { id: 'en-monetize', lang: 'en', langName: '英文区', category: 'monetize', catName: '变现', prompt: '请帮我列出24小时内（包含【英文区】）x上最热门的5条【变现】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { id: 'ja-create', lang: 'ja', langName: '日文区', category: 'create', catName: '创作', prompt: '请帮我列出24小时内（包含【日文区】）x上最热门的5条【创作】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { id: 'ja-monetize', lang: 'ja', langName: '日文区', category: 'monetize', catName: '变现', prompt: '请帮我列出24小时内（包含【日文区】）x上最热门的5条【变现】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
];

/**
 * 提取现有知识库已收录的 URL、文章 ID 与推文 ID 清单
 */
export function getExistingDatabaseIds() {
  const existingSet = new Set();
  const existingUrls = [];

  if (!fs.existsSync(ARTICLES_DIR)) return { existingSet, existingUrls };

  const files = fs.readdirSync(ARTICLES_DIR).filter(f => f.startsWith('wf-') && f.endsWith('.md'));
  for (const f of files) {
    const filePath = path.join(ARTICLES_DIR, f);
    const content = fs.readFileSync(filePath, 'utf8');

    const urlMatch = content.match(/source_url:\s*"([^"]+)"/);
    if (urlMatch) {
      const u = urlMatch[1].trim();
      existingUrls.push(u);
      existingSet.add(u);

      const idMatch = u.match(/(?:article|status)\/(\d+)/);
      if (idMatch) {
        existingSet.add(idMatch[1]);
      }
    }
  }

  return { existingSet, existingUrls };
}

/**
 * 从 X 个人书签采集候选
 */
export function collectBookmarksCandidates(existingSet) {
  console.log('\n🔖 [书签采集] 正在通过 twitter-cli 读取个人书签与文件夹...');
  const candidates = [];
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8' };

  // 1. 尝试拉取书签文件夹列表
  let folderIds = ['2067229774653899022']; // 默认包含 "x 增长"
  try {
    const out = execSync('twitter bookmarks folders --json', { env, encoding: 'utf-8', timeout: 30000 });
    const s = out.indexOf('{');
    const e = out.lastIndexOf('}');
    if (s !== -1 && e !== -1) {
      const parsed = JSON.parse(out.slice(s, e + 1));
      if (parsed.data && Array.isArray(parsed.data)) {
        const growthFolder = parsed.data.find(f => f.name.includes('增长') || f.name.includes('Growth'));
        if (growthFolder) folderIds = [growthFolder.id];
      }
    }
  } catch (e) {
    console.warn('⚠️ 读取书签文件夹列表提示:', e.message);
  }

  // 2. 拉取指定文件夹中的书签
  for (const fid of folderIds) {
    try {
      console.log(`  ↪️ 正在扫描书签文件夹 ID: ${fid}...`);
      const out = execSync(`twitter bookmarks folders ${fid} -n 100 --json`, { env, encoding: 'utf-8', timeout: 45000 });
      const s = out.indexOf('{');
      const e = out.lastIndexOf('}');
      if (s !== -1 && e !== -1) {
        const parsed = JSON.parse(out.slice(s, e + 1));
        const tweets = parsed.data || [];
        for (const t of tweets) {
          const tweetId = t.id;
          const urls = t.urls || [];
          const text = t.text || '';
          
          let targetUrl = t.url || `https://x.com/i/status/${tweetId}`;
          let isArticle = false;
          for (const u of urls) {
            if (u.includes('article')) {
              targetUrl = u;
              isArticle = true;
              break;
            }
          }

          const tidM = targetUrl.match(/(?:article|status)\/(\d+)/);
          const entityId = tidM ? tidM[1] : tweetId;

          if (existingSet.has(targetUrl) || existingSet.has(entityId) || existingSet.has(tweetId)) {
            continue;
          }

          let category = 'monetize';
          if (/视频|制片|运镜|画|Logo|动画|剪辑|视觉/i.test(text)) category = 'create';
          else if (/Agent|工作流|知识库|本地部署|Ollama|Prompt/i.test(text)) category = 'agent';

          candidates.push({
            url: targetUrl,
            tweet_url: `https://x.com/i/status/${tweetId}`,
            title: t.articleTitle || text.split('\n')[0].slice(0, 100),
            author: `${t.author?.name || 'Creator'} (@${t.author?.screenName || 'user'})`,
            category,
            lang: t.lang === 'en' ? 'en' : 'zh',
            source: 'bookmark',
            views: t.metrics?.views || 0,
            bookmarks: t.metrics?.bookmarks || 0,
            likes: t.metrics?.likes || 0
          });
        }
      }
    } catch (e) {
      console.warn(`⚠️ 扫描书签文件夹 ${fid} 异常:`, e.message);
    }
  }

  console.log(`✅ [书签采集完毕] 发现 ${candidates.length} 条未收录的高价值书签候选！`);
  return candidates;
}

/**
 * Grok 单矩阵检索
 */
async function queryGrokSingle(page, promptItem) {
  console.log(`\n🤖 [Grok 检索] 正在检索: [${promptItem.langName} × ${promptItem.catName}]`);
  await page.goto('https://x.com/i/grok', { waitUntil: 'domcontentloaded', timeout: 35000 });
  await page.waitForTimeout(3000);

  const inputArea = page.locator('textarea[placeholder*="Grok"], div[data-testid="tweetTextarea_0"], div[contenteditable="true"], textarea').first();
  await inputArea.waitFor({ state: 'visible', timeout: 10000 });
  await inputArea.click();
  await page.waitForTimeout(500);

  await page.keyboard.insertText(promptItem.prompt);
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');

  let waited = 0;
  while (waited < 50000) {
    await page.waitForTimeout(4000);
    waited += 4000;

    const isThinking = await page.evaluate(() => {
      const text = document.body.innerText || '';
      return text.includes('思考中') || text.includes('Thinking') || text.includes('在 X 上搜索');
    });
    const linksCount = await page.evaluate(() => document.querySelectorAll('a[href*="/article/"], a[href*="/status/"]').length);

    if (!isThinking && waited >= 15000 && (linksCount > 0 || waited >= 40000)) {
      break;
    }
  }

  const rawItems = await page.evaluate(() => {
    const text = document.body.innerText || '';
    const allLinks = Array.from(document.querySelectorAll('a')).map(a => ({
      href: a.href,
      text: a.innerText.trim(),
    })).filter(a => a.href.includes('/article/') || a.href.includes('/status/'));

    return { fullText: text, links: allLinks };
  });

  return rawItems;
}

/**
 * 节点 1 总入口：多源采集与排重
 */
export async function runStage1CollectLinks(options = {}) {
  const { grok = true, bookmarks = true, lang, category, dryRun = false } = options;

  console.log('====================================================');
  console.log('🔍 [节点 1] 全网工作流链接采集与全域排重系统');
  console.log('====================================================');

  const { existingSet, existingUrls } = getExistingDatabaseIds();
  console.log(`✓ 现有知识库已收录 ${existingUrls.length} 篇工作流文档（自动排重保护已开启）`);

  let allCandidates = [];

  // 1. 书签采集
  if (bookmarks) {
    const bookmarkCandidates = collectBookmarksCandidates(existingSet);
    allCandidates.push(...bookmarkCandidates);
  }

  // 2. Grok 矩阵采集
  if (grok) {
    let promptsToRun = PROMPT_MATRIX;
    if (lang) promptsToRun = promptsToRun.filter(p => p.lang === lang);
    if (category) promptsToRun = promptsToRun.filter(p => p.category === category);

    console.log(`\n🌐 准备执行 Grok 检索矩阵，共 ${promptsToRun.length} 组...`);
    try {
      const browser = await chromium.connectOverCDP(CDP_URL);
      const context = browser.contexts()[0];
      const page = await context.newPage();

      try {
        for (const p of promptsToRun) {
          const res = await queryGrokSingle(page, p);
          for (const l of res.links) {
            const url = l.href;
            const idM = url.match(/(?:article|status)\/(\d+)/);
            const id = idM ? idM[1] : url;

            if (existingSet.has(url) || existingSet.has(id)) continue;

            allCandidates.push({
              url,
              tweet_url: url,
              title: l.text || 'Grok 推荐实战工作流',
              author: 'Grok 推荐',
              category: p.category,
              lang: p.lang,
              source: 'grok',
              views: 0,
              bookmarks: 0,
              likes: 0
            });
          }
          await page.waitForTimeout(2000);
        }
      } finally {
        await page.close();
      }
    } catch (e) {
      console.warn('⚠️ Grok CDP 检索异常 (请确保 Chrome 9221 已启动):', e.message);
    }
  }

  // 3. 多源去重
  const dedupedMap = new Map();
  for (const c of allCandidates) {
    const idM = c.url.match(/(?:article|status)\/(\d+)/);
    const key = idM ? idM[1] : c.url;
    if (!existingSet.has(key) && !dedupedMap.has(key)) {
      dedupedMap.set(key, c);
    }
  }

  const finalCandidates = Array.from(dedupedMap.values());
  console.log(`\n📊 [排重完毕] 共计发现 ${finalCandidates.length} 条全新候选链接（已剔除已有库与成对重复）`);

  if (!dryRun) {
    fs.writeFileSync(STAGE1_OUTPUT_FILE, JSON.stringify(finalCandidates, null, 2), 'utf8');
    console.log(`💾 [暂存成功] 候选清单已写入: ${STAGE1_OUTPUT_FILE}`);
  }

  return finalCandidates;
}

if (process.argv[1]?.endsWith('stage1_collect_links.mjs')) {
  runStage1CollectLinks().catch(console.error);
}
