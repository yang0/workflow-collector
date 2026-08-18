import fs from 'node:fs';
import path from 'node:path';
import { PROMPT_MATRIX, queryGrokForWorkflows } from './grok_client.mjs';
import { extractArticle } from './article_extractor.mjs';
import { buildArticleDocument } from './translator.mjs';

const WORKFLOWS_DIR = 'G:/x-expert/workflows-doc';
const ARTICLES_DIR = path.join(WORKFLOWS_DIR, 'articles');

/**
 * 获取当前已收录的所有文章 source_url 清单及最大编号
 */
function getExistingWorkflows() {
  const existingUrls = new Set();
  let maxId = 0;

  if (!fs.existsSync(ARTICLES_DIR)) {
    return { existingUrls, maxId };
  }

  const files = fs.readdirSync(ARTICLES_DIR).filter(f => f.startsWith('wf-') && f.endsWith('.md'));
  for (const f of files) {
    const filePath = path.join(ARTICLES_DIR, f);
    const content = fs.readFileSync(filePath, 'utf8');
    
    // 匹配 id
    const idMatch = content.match(/id:\s*"(\d+)"/);
    if (idMatch) {
      const num = parseInt(idMatch[1], 10);
      if (num > maxId) maxId = num;
    }

    // 匹配 source_url
    const urlMatch = content.match(/source_url:\s*"([^"]+)"/);
    if (urlMatch) {
      existingUrls.add(urlMatch[1].trim());
      // 兼容两种 URL 格式: /username/article/ID 与 /i/article/ID
      const idExtract = urlMatch[1].match(/\/article\/(\d+)/);
      if (idExtract) {
        existingUrls.add(idExtract[1]);
      }
    }
  }

  return { existingUrls, maxId };
}

/**
 * 映射赛道为 5 大分类名称
 */
function getCategoryDisplayName(cat) {
  if (cat === 'create') return '🎬 视频与制片';
  if (cat === 'monetize') return '💰 商业与变现';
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
 * 主执行流水线
 */
async function main() {
  const args = process.argv.slice(2);
  const isAll = args.includes('--all');
  const isDryRun = args.includes('--dry-run');
  const langArg = args.find((_, i) => args[i - 1] === '--lang');
  const typeArg = args.find((_, i) => args[i - 1] === '--type');

  let targetPrompts = PROMPT_MATRIX;
  if (!isAll && (langArg || typeArg)) {
    targetPrompts = PROMPT_MATRIX.filter(p => {
      if (langArg && p.lang !== langArg) return false;
      if (typeArg && p.category !== typeArg) return false;
      return true;
    });
  }

  console.log('====================================================');
  console.log('🚀 [Workflow Collector] 启动 X 工作流自动化采集与精翻 Skill');
  console.log(`📋 本次执行任务数: ${targetPrompts.length} 组提示词检索`);
  console.log('====================================================');

  const { existingUrls, maxId } = getExistingWorkflows();
  console.log(`✓ 现有知识库已收录 ${existingUrls.size} 篇唯一文章，当前最大编号: [${maxId}]`);

  let currentNextId = maxId;
  const newlyIngested = [];

  for (let i = 0; i < targetPrompts.length; i++) {
    const promptItem = targetPrompts[i];
    console.log(`\n--- [${i + 1}/${targetPrompts.length}] 处理矩阵: ${promptItem.langName} × ${promptItem.catName} ---`);

    try {
      // 1. 发送提示词至 Grok
      const discoveredUrls = await queryGrokForWorkflows(promptItem);

      if (isDryRun) {
        console.log('ℹ️ [Dry Run 模式] 跳过后续正文提取与落盘。');
        continue;
      }

      // 2. 逐一排重与抓取
      for (const url of discoveredUrls) {
        const articleIdMatch = url.match(/\/article\/(\d+)/);
        const articleId = articleIdMatch ? articleIdMatch[1] : url;

        if (existingUrls.has(url) || (articleIdMatch && existingUrls.has(articleId))) {
          console.log(`⏩ [排重跳过] 文章已存在于库中: ${url}`);
          continue;
        }

        console.log(`✨ [发现新文章] 开始采集: ${url}`);
        try {
          // 3. 提取全视觉内容
          const extracted = await extractArticle(url);
          currentNextId++;
          const formattedId = String(currentNextId).padStart(2, '0');
          const categoryName = getCategoryDisplayName(promptItem.category);

          // 4. 组装与翻译
          const { refinedTitle, content } = await buildArticleDocument(extracted, formattedId, categoryName);
          const slug = generateSlug(refinedTitle);
          const filename = `wf-${formattedId}-${slug}.md`;
          const targetFilePath = path.join(ARTICLES_DIR, filename);

          fs.writeFileSync(targetFilePath, content, 'utf8');
          console.log(`✅ [入库成功] [${formattedId}] ${refinedTitle} -> ${filename}`);

          existingUrls.add(url);
          if (articleIdMatch) existingUrls.add(articleId);
          newlyIngested.push({ id: formattedId, title: refinedTitle, url, lang: extracted.language });
        } catch (e) {
          console.error(`❌ [提取失败] ${url}:`, e.message);
        }
      }
    } catch (err) {
      console.error(`❌ [Grok 检索异常]:`, err.message);
    }
  }

  // 3. 刷新双索引
  if (newlyIngested.length > 0) {
    console.log('\n🔄 正在刷新 workflows-doc 分类双索引...');
    try {
      const updateScript = path.join('G:/x-expert/tools/update_workflows_index.mjs');
      if (fs.existsSync(updateScript)) {
        const { updateWorkflowsIndex } = await import(`file:///${updateScript.replace(/\\/g, '/')}`);
        updateWorkflowsIndex();
      }
    } catch (e) {
      console.warn('⚠️ 索引刷新提示:', e.message);
    }
  }

  console.log('\n====================================================');
  console.log(`🎉 [采集完成] 本次共新增入库 ${newlyIngested.length} 篇高质量工作流长文！`);
  console.log('====================================================');
  for (const item of newlyIngested) {
    console.log(`  [${item.id}] [${item.lang}] ${item.title}`);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
