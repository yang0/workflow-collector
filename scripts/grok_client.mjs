import { createCdpClient } from './cdp_helper.mjs';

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

  const client = await createCdpClient('x.com');

  // 1. 确保在 Grok 页面
  await client.send('Runtime.evaluate', {
    expression: `(() => {
      if (!location.href.includes('/i/grok') && !location.href.includes('grok')) {
        location.href = 'https://x.com/i/grok';
      }
    })()`
  });

  await new Promise(r => setTimeout(r, 4000));

  // 2. 找到输入框并填入提示词
  const inputRes = await client.send('Runtime.evaluate', {
    expression: `(() => {
      const textarea = document.querySelector('textarea, div[contenteditable="true"], [data-testid="grok-input"]');
      if (!textarea) return { error: 'Grok input box not found' };

      textarea.focus();
      if (textarea.tagName === 'TEXTAREA') {
        textarea.value = ${JSON.stringify(promptItem.prompt)};
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        textarea.innerText = ${JSON.stringify(promptItem.prompt)};
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }

      return { success: true };
    })()`,
    returnByValue: true
  });

  if (inputRes.result?.result?.value?.error) {
    console.error('❌ 输入框定位失败:', inputRes.result.result.value.error);
    client.close();
    return [];
  }

  await new Promise(r => setTimeout(r, 800));

  // 3. 点击发送按钮或回车
  await client.send('Runtime.evaluate', {
    expression: `(() => {
      const btn = document.querySelector('[data-testid="grok-send-button"], button[aria-label*="Grok"], button[aria-label*="Send"], div[role="button"][aria-label*="Send"], button[type="submit"]');
      if (btn) {
        btn.click();
      } else {
        const textarea = document.querySelector('textarea, div[contenteditable="true"]');
        if (textarea) {
          textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        }
      }
    })()`
  });

  console.log('⏳ 提示词已发送，等待 Grok 深度搜索与完整生成（最多 60s）...');

  // 4. 轮询等待 Grok 生成完毕
  let totalWaited = 0;
  while (totalWaited < 60000) {
    await new Promise(r => setTimeout(r, 4000));
    totalWaited += 4000;

    const statusCheck = await client.send('Runtime.evaluate', {
      expression: `(() => {
        const text = document.body.innerText || '';
        const isThinking = text.includes('思考中') || text.includes('Thinking') || text.includes('努力思考') || text.includes('在 X 上搜索');
        const links = Array.from(document.querySelectorAll('a[href*="/article/"]')).map(a => a.href);
        const allLinks = Array.from(document.querySelectorAll('a')).map(a => a.href).filter(h => h.includes('x.com/') && (h.includes('/article/') || h.includes('/status/')));
        
        return {
          isThinking,
          articleLinks: [...new Set(links)],
          allXLinks: [...new Set(allLinks)],
          textSnippet: text.slice(-300)
        };
      })()`,
      returnByValue: true
    });

    const status = statusCheck.result?.result?.value;
    process.stdout.write(`\r  [已等待 ${totalWaited / 1000}s] 思考/搜索中: ${status?.isThinking} | 发现 Article 链接: ${status?.articleLinks?.length || 0}`);

    if (!status?.isThinking && totalWaited >= 12000 && (status?.articleLinks?.length > 0 || totalWaited >= 35000)) {
      console.log('\n✓ Grok 生成完成！');
      break;
    }
  }

  // 5. 提取文章链接及上下文
  const extractUrlsRes = await client.send('Runtime.evaluate', {
    expression: `(() => {
      const links = Array.from(document.querySelectorAll('a[href*="/article/"]')).map(a => ({
        url: a.href,
        text: (a.innerText || '').trim()
      }));

      // 从文本正文中正则提取裸露的 x article 链接
      const bodyText = document.body.innerText || '';
      const textMatches = bodyText.match(/https:\\/\\/x\\.com\\/[^\\s\\n\\/]+\\/article\\/[0-9]+/g) || [];
      const iMatches = bodyText.match(/https:\\/\\/x\\.com\\/i\\/article\\/[0-9]+/g) || [];
      
      const allUrls = [...new Set([...links.map(l => l.url), ...textMatches, ...iMatches])];
      return allUrls;
    })()`,
    returnByValue: true
  });

  const discoveredUrls = extractUrlsRes.result?.result?.value || [];
  console.log(`\n🎉 [${promptItem.langName} × ${promptItem.catName}] 共发现 ${discoveredUrls.length} 篇候选 X 工作流文章:`);
  for (const u of discoveredUrls) {
    console.log(`  🔗 ${u}`);
  }

  client.close();
  return discoveredUrls;
}
