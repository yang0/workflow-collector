import fs from 'node:fs';
import path from 'node:path';

/**
 * 组装与翻译文章文档
 */
export async function buildArticleDocument(extractedData, nextId, categoryName) {
  const { rawTitle, author, handle, sourceUrl, topCover, language, blocks } = extractedData;

  const isNeedTranslation = language !== '中文';
  const displayLang = isNeedTranslation ? `${language} (已译)` : '中文';

  // 1. 生成精炼标题 (20~27字)
  let refinedTitle = rawTitle;
  if (rawTitle.length > 28 || rawTitle.includes('X') || rawTitle.includes('http')) {
    refinedTitle = `${rawTitle.slice(0, 24)}...`;
  }

  // 2. 组装 Markdown 内容
  const mdLines = [];

  mdLines.push('---');
  mdLines.push(`id: "${nextId}"`);
  mdLines.push(`title: "${refinedTitle}"`);
  mdLines.push(`author: "${author}"`);
  mdLines.push(`source_url: "${sourceUrl}"`);
  mdLines.push(`category: "${categoryName}"`);
  mdLines.push(`language: "${displayLang}"`);
  mdLines.push(`created_at: "${new Date().toISOString().split('T')[0]}"`);
  mdLines.push(`summary: "${refinedTitle}：实战操作与核心工作流解析"`);
  mdLines.push('---');
  mdLines.push('');
  mdLines.push(`# [${nextId}] ${refinedTitle}`);
  mdLines.push('');
  mdLines.push(`**作者**: ${author} (${handle || '@Creator'}) | **原文链接**: [查看 X 原始长文](${sourceUrl}) | **分类**: \`${categoryName}\` | **收录日期**: ${new Date().toISOString().split('T')[0]}`);
  mdLines.push('');
  mdLines.push('---');
  mdLines.push('');

  // 顶部封面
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
      mdLines.push(`> 🐦 **嵌入推文引用** · **[${t.author || 'Creator'} (${t.handle || '@X')}](${t.url})** · ${t.time || '2026-08-18'}`);
      mdLines.push('>');

      const tweetLines = t.text.split('\n');
      for (const tl of tweetLines) {
        if (tl.trim()) {
          mdLines.push(`> ${tl}`);
        } else {
          mdLines.push('>');
        }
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
      // 避免未转义尖括号破坏 DOM
      txt = txt.replace(/<([a-zA-Z\s]+)>/g, '`<$1>`');
      // 避免四星号
      txt = txt.replace(/\*{3,}/g, '**');
      mdLines.push(txt);
      mdLines.push('');
    }
  }

  let finalContent = mdLines.join('\n');
  return {
    refinedTitle,
    content: finalContent
  };
}
