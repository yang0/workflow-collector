import fs from 'node:fs';

const PLAYWRIGHT_CORE = 'file:///E:/projectHome/media-cli/grok/cli/node_modules/playwright-core/index.js';
const CDP_URL = 'http://127.0.0.1:9221';

/**
 * 6 组提示词配置矩阵
 */
export const PROMPT_MATRIX = [
  { lang: 'zh', langName: '中文区', category: 'create', catName: '创作', prompt: '请帮我列出24小时内（包含【中文区】）x上最热门的5条【创作】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { lang: 'zh', langName: '中文区', category: 'monetize', catName: '变现', prompt: '请帮我列出24小时内（包含【中文区】）x上最热门的5条【变现】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { lang: 'en', langName: '英文区', category: 'create', catName: '创作', prompt: '请帮我列出24小时内（包含【英文区】）x上最热门的5条【创作】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { lang: 'en', langName: '英文区', category: 'monetize', catName: '变现', prompt: '请帮我列出24小时内（包含【英文区】）x上最热门的5条【变现】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { lang: 'ja', langName: '日文区', category: 'create', catName: '创作', prompt: '请帮我列出24小时内（包含【日文区】）x上最热门的5条【创作】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
  { lang: 'ja', langName: '日文区', category: 'monetize', catName: '变现', prompt: '请帮我列出24小时内（包含【日文区】）x上最热门的5条【变现】类workflow。只要文章，不要短推，不要引流贴，要完整的工作流分享。只要x上的文章。' },
];

export async function queryGrokForWorkflows(promptItem) {
  console.log(`\n🤖 [Grok 检索] 正在向 Grok 发送查询: [${promptItem.langName} × ${promptItem.catName}]`);
  console.log(`💬 提示词: ${promptItem.prompt}`);

  const pkg = (await import(PLAYWRIGHT_CORE)).default;
  const { chromium } = pkg;
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();

  try {
    await page.goto('https://x.com/i/grok', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.waitForTimeout(3000);

    const inputArea = page.locator('textarea[placeholder*="Grok"], div[data-testid="tweetTextarea_0"], div[contenteditable="true"], textarea').first();
    await inputArea.waitFor({ state: 'visible', timeout: 10000 });
    await inputArea.click();
    await page.waitForTimeout(500);

    await page.keyboard.insertText(promptItem.prompt);
    await page.waitForTimeout(1000);
    await page.keyboard.press('Enter');

    console.log('⏳ 提示词已发送，等待 Grok 深度搜索与完整生成（最长 55s）...');

    // 轮询等待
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
        console.log('\n✓ Grok 生成完成！');
        break;
      }
    }

    // 提取所有 X 链接（包括 /article/ 与 /status/）并严格清洗
    const discoveredUrls = await page.evaluate(() => {
      const allLinks = Array.from(document.querySelectorAll('a')).map(a => a.href);
      const text = document.body.innerText || '';

      const articleMatches = text.match(/https:\/\/x\.com\/(?:[^\s\n\/]+\/article|i\/article)\/(\d+)/g) || [];
      const statusMatches = text.match(/https:\/\/x\.com\/[a-zA-Z0-9_]+\/status\/(\d+)/g) || [];

      const domMatches = allLinks.map(l => {
        const art = l.match(/https:\/\/x\.com\/(?:[^\s\n\/]+\/article|i\/article)\/(\d+)/);
        if (art) return art[0];
        const st = l.match(/https:\/\/x\.com\/[a-zA-Z0-9_]+\/status\/(\d+)/);
        if (st) return st[0];
        return null;
      }).filter(Boolean);

      const combined = [...new Set([...articleMatches, ...statusMatches, ...domMatches])];
      return combined.filter(u => !u.includes('/i/grok') && !u.includes('/home') && !u.includes('/explore'));
    });

    console.log(`\n🎉 [${promptItem.langName} × ${promptItem.catName}] 共提取到 ${discoveredUrls.length} 篇候选长文/工作流链接:`);
    for (const u of discoveredUrls) {
      console.log(`  🔗 ${u}`);
    }

    await page.close();
    return discoveredUrls;
  } catch (err) {
    console.error('❌ Grok 交互出错:', err.message);
    try { await page.close(); } catch (e) {}
    return [];
  }
}
