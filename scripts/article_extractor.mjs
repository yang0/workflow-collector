import pkg from 'file:///E:/projectHome/media-cli/grok/cli/node_modules/playwright-core/index.js';
const { chromium } = pkg;

const CDP_URL = 'http://127.0.0.1:9221';

/**
 * 高保真提取 X 长文全视觉内容（含全量滚动加载与 Thread 穿透）
 */
export async function extractArticle(articleUrl) {
  console.log(`\n📥 [全量视觉提取] 正在抓取: ${articleUrl}`);
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();

  try {
    await page.goto(articleUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.waitForTimeout(4000);

    // 1. 如果是 status 页面，检查是否嵌入了长文链接并跳转
    if (articleUrl.includes('/status/')) {
      const articleLink = await page.evaluate(() => {
        const a = document.querySelector('a[href*="/article/"]');
        return a ? a.href : null;
      });
      if (articleLink) {
        console.log(`↪️ 发现嵌入的长文链接，正在跳转至长文页面: ${articleLink}`);
        await page.goto(articleLink, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(4000);
      }
    }

    // 2. 点击“显示原文”
    try {
      const origBtn = page.locator('button:has-text("显示原文"), span:has-text("显示原文")').first();
      if (await origBtn.count() > 0) {
        await origBtn.click();
        await page.waitForTimeout(1000);
      }
    } catch (e) {}

    // 3. 全局滚动，触发长文所有虚拟化 DOM 节点与懒加载图片
    for (let s = 0; s < 18; s++) {
      await page.evaluate(() => window.scrollBy(0, 1200));
      await page.waitForTimeout(300);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1000);

    // 4. 展开推文中的“显示更多”
    try {
      const showMoreBtns = page.locator('button:has-text("显示更多"), span:has-text("显示更多"), button:has-text("Show more"), span:has-text("Show more")');
      const count = await showMoreBtns.count();
      for (let i = 0; i < count; i++) {
        await showMoreBtns.nth(i).click().catch(() => {});
      }
      if (count > 0) await page.waitForTimeout(1500);
    } catch (e) {}

    // 5. 递归高保真解析 DOM 树（提取所有段落与格式）
    const parsed = await page.evaluate(() => {
      try {
        // 1. 标题
        const titleEl = document.querySelector('[data-testid="twitter-article-title"]');
        const rawTitle = titleEl ? titleEl.innerText.trim() : document.title.replace(/ \/ X$/, '').trim();

        // 2. 作者与 Handle
        const userEl = document.querySelector('[data-testid="User-Name"]');
        let author = 'Creator';
        let handle = '';
        if (userEl) {
          const lines = userEl.innerText.split('\n');
          author = lines[0] || 'Creator';
          handle = lines.find(s => s.startsWith('@')) || '';
        }

        // 3. 顶部宽幅封面
        const coverImg = document.querySelector('article > div:first-child img:not([src*="profile_images"]):not([src*="emoji"])') || document.querySelector('img[src*="pbs.twimg.com/media/"]');
        const topCover = coverImg ? coverImg.src : null;

        const editor = document.querySelector('[data-contents="true"]');
        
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

          // 嵌入推文
          const tweetEl = el.querySelector('[data-testid="tweet"]') || (el.querySelector('a[href*="/status/"]') && (el.querySelector('[data-testid="tweetText"]') || className.includes('section') || tag === 'SECTION'));
          let tweetData = null;

          // 提取所有媒体/视频海报帧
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

        return {
          rawTitle,
          author,
          handle,
          topCover,
          blocks
        };
      } catch(err) {
        return { error: err.message, stack: err.stack };
      }
    });

    await page.close();

    if (parsed.error) {
      throw new Error(`DOM Extraction error: ${parsed.error}`);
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
      sourceUrl: articleUrl,
      topCover: parsed.topCover,
      language,
      blocks: parsed.blocks || []
    };
  } catch (e) {
    try { await page.close(); } catch (err) {}
    throw e;
  }
}
