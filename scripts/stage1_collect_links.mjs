import fs from 'node:fs';
import path from 'node:path';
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
 * 从单次 Grok 交互中提取结构化条目（标题、简介、URL）
 */
async function queryGrokSingle(page, promptItem) {
  console.log(`\n🤖 [Grok 检索] 正在检索: [${promptItem.langName} × ${promptItem.catName}]`);
  console.log(`💬 提示词: ${promptItem.prompt}`);

  await page.goto('https://x.com/i/grok', { waitUntil: 'domcontentloaded', timeout: 35000 });
  await page.waitForTimeout(3000);

  const inputArea = page.locator('textarea[placeholder*="Grok"], div[data-testid="tweetTextarea_0"], div[contenteditable="true"], textarea').first();
  await inputArea.waitFor({ state: 'visible', timeout: 10000 });
  await inputArea.click();
  await page.waitForTimeout(500);

  await page.keyboard.insertText(promptItem.prompt);
  await page.waitForTimeout(1000);
  await page.keyboard.press('Enter');

  console.log('⏳ 提示词已发送，等待 Grok 深度搜索与完整输出（最长 55s）...');

  let waited = 0;
  while (waited < 55000) {
    await page.waitForTimeout(4000);
    waited += 4000;

    const isThinking = await page.evaluate(() => {
      const text = document.body.innerText || '';
      return text.includes('思考中') || text.includes('Thinking') || text.includes('努力思考') || text.includes('在 X 上搜索');
    });

    const linksCount = await page.evaluate(() => {
      return document.querySelectorAll('a[href*="/article/"], a[href*="/status/"]').length;
    });

    process.stdout.write(`\r  [已等待 ${waited / 1000}s] 思考中: ${isThinking} | 发现 X 链接数: ${linksCount}`);

    if (!isThinking && waited >= 15000 && (linksCount > 0 || waited >= 45000)) {
      console.log('\n✓ Grok 生成完毕！');
      break;
    }
  }

  // 结构化提取 Grok 最后一轮回复中的全部推荐条目
  const rawItems = await page.evaluate(() => {
    const text = document.body.innerText || '';
    const allLinks = Array.from(document.querySelectorAll('a')).map(a => ({
      href: a.href,
      text: (a.innerText || '').trim()
    }));

    // 匹配所有 x.com article 与 status 链接
    const articleMatches = text.match(/https:\/\/x\.com\/(?:[^\s\n\/]+\/article|i\/article)\/(\d+)/g) || [];
    const statusMatches = text.match(/https:\/\/x\.com\/[a-zA-Z0-9_]+\/status\/(\d+)/g) || [];

    const domMatches = allLinks.map(l => {
      const art = l.href.match(/https:\/\/x\.com\/(?:[^\s\n\/]+\/article|i\/article)\/(\d+)/);
      if (art) return { url: art[0], text: l.text };
      const st = l.href.match(/https:\/\/x\.com\/[a-zA-Z0-9_]+\/status\/(\d+)/);
      if (st) return { url: st[0], text: l.text };
      return null;
    }).filter(Boolean);

    const urlsMap = new Map();
    for (const m of domMatches) {
      if (!urlsMap.has(m.url)) urlsMap.set(m.url, m.text);
    }
    for (const u of [...articleMatches, ...statusMatches]) {
      if (!urlsMap.has(u)) urlsMap.set(u, '');
    }

    const validUrls = Array.from(urlsMap.entries())
      .filter(([u]) => !u.includes('/i/grok') && !u.includes('/home') && !u.includes('/explore'))
      .map(([url, linkText]) => ({ url, linkText }));

    return {
      fullText: text.slice(-4000), // 最近的 Grok 回复文本
      validUrls
    };
  });

  return rawItems;
}

/**
 * 节点一主入口：全量 6 矩阵链接采集与去重
 */
export async function runStage1LinkCollection() {
  console.log('====================================================');
  console.log('📌 [工作节点 1] X 工作流链接采集与排重系统启动');
  console.log(`📋 计划检索 6 大矩阵（中/英/日 × 创作/变现）`);
  console.log('====================================================');

  const { existingSet, existingUrls } = getExistingDatabaseIds();
  console.log(`✓ 现有知识库已收录: ${existingUrls.length} 篇长文（全量 ID 集合: ${existingSet.size} 个）`);

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();

  const allDiscovered = [];
  const sessionUrlSet = new Set();

  try {
    for (let i = 0; i < PROMPT_MATRIX.length; i++) {
      const matrixItem = PROMPT_MATRIX[i];
      console.log(`\n▶ [${i + 1}/6] 执行矩阵: ${matrixItem.langName} × ${matrixItem.catName}`);

      const result = await queryGrokSingle(page, matrixItem);
      const urls = result.validUrls || [];

      console.log(`  🔍 原始提取到 ${urls.length} 个候选链接`);

      for (const item of urls) {
        const u = item.url;
        const idMatch = u.match(/(?:article|status)\/(\d+)/);
        const entityId = idMatch ? idMatch[1] : u;

        const isHistoricalDuplicate = existingSet.has(u) || existingSet.has(entityId);
        const isSessionDuplicate = sessionUrlSet.has(u) || sessionUrlSet.has(entityId);

        sessionUrlSet.add(u);
        sessionUrlSet.add(entityId);

        allDiscovered.push({
          matrixId: matrixItem.id,
          lang: matrixItem.langName,
          category: matrixItem.catName,
          url: u,
          id: entityId,
          linkText: item.linkText,
          isDuplicate: isHistoricalDuplicate || isSessionDuplicate,
          duplicateReason: isHistoricalDuplicate ? '已在知识库中' : (isSessionDuplicate ? '批次内重复' : null),
          status: (isHistoricalDuplicate || isSessionDuplicate) ? 'SKIPPED' : 'READY_TO_DOWNLOAD'
        });
      }
    }
  } finally {
    await page.close();
  }

  // 汇总去重结果
  const cleanFreshCandidates = allDiscovered.filter(item => item.status === 'READY_TO_DOWNLOAD');

  // 保存到暂存区供节点 2 下载消费
  const stagingPayload = {
    generated_at: new Date().toISOString(),
    total_scanned: allDiscovered.length,
    fresh_count: cleanFreshCandidates.length,
    skipped_count: allDiscovered.length - cleanFreshCandidates.length,
    candidates: cleanFreshCandidates,
    all_records: allDiscovered
  };

  fs.writeFileSync(STAGE1_OUTPUT_FILE, JSON.stringify(stagingPayload, null, 2), 'utf8');
  console.log(`\n💾 [暂存成功] 已生成待下载候选链接清单: ${STAGE1_OUTPUT_FILE}`);

  console.log('\n====================================================');
  console.log(`🎉 [节点 1 采集完成] 共扫描 ${allDiscovered.length} 条链接，排重后全新待下载: ${cleanFreshCandidates.length} 篇`);
  console.log('====================================================');

  console.log('\n📋 【全新待下载工作流长文清单】：');
  cleanFreshCandidates.forEach((c, idx) => {
    console.log(`  ${idx + 1}. [${c.lang} | ${c.category}] ${c.linkText || c.url}`);
    console.log(`     🔗 链接: ${c.url}`);
  });

  return stagingPayload;
}

if (process.argv[1]?.endsWith('stage1_collect_links.mjs')) {
  runStage1LinkCollection()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Fatal error in stage 1:', err);
      process.exit(1);
    });
}
