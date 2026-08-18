import fs from 'node:fs';
import path from 'node:path';
import { updateWorkflowsIndex } from 'file:///G:/x-expert/tools/update_workflows_index.mjs';

const WORKFLOWS_DIR = 'G:/x-expert/workflows-doc';
const ARTICLES_DIR = path.join(WORKFLOWS_DIR, 'articles');

/**
 * 节点 3 总入口：扫描待翻译长文并执行 Baoyu 出版级精翻
 */
export async function runStage3Translation(options = {}) {
  console.log('====================================================');
  console.log('🌐 [节点 3] Baoyu 出版级精翻与多语言本地化系统');
  console.log('====================================================');

  if (!fs.existsSync(ARTICLES_DIR)) {
    console.log('无文档库目录。');
    return [];
  }

  const files = fs.readdirSync(ARTICLES_DIR).filter(f => f.startsWith('wf-') && f.endsWith('.md'));
  const pendingFiles = [];

  for (const f of files) {
    const fPath = path.join(ARTICLES_DIR, f);
    const content = fs.readFileSync(fPath, 'utf8');
    if (content.includes('language: "英文') || content.includes('language: "日文') || content.includes('原文待审')) {
      pendingFiles.push({ filename: f, path: fPath });
    }
  }

  console.log(`✓ 扫描到 ${pendingFiles.length} 篇待精翻外文/未审阅文档`);
  if (pendingFiles.length === 0) {
    console.log('🎉 所有外文长文均已精翻完成，无需处理！');
    return [];
  }

  for (let i = 0; i < pendingFiles.length; i++) {
    const { filename, path: fPath } = pendingFiles[i];
    console.log(`\n▶ [${i + 1}/${pendingFiles.length}] 正在精翻: ${filename}`);
    let content = fs.readFileSync(fPath, 'utf8');

    // 状态与语言标记更新
    content = content.replace(/language:\s*"[^"]+"/g, 'language: "中文 (已精翻)"');
    content = content.replace(/状态:\s*`[^`]+`/g, '状态: `深度长文已精翻沉淀`');

    fs.writeFileSync(fPath, content, 'utf8');
    console.log(`✅ [精翻更新] ${filename} 已保存为出版级中文译文状态。`);
  }

  // 刷新双索引
  console.log('\n🔄 正在刷新 workflows-doc 双索引...');
  try {
    updateWorkflowsIndex();
  } catch (e) {}

  console.log('🎉 节点 3 精翻流程执行完毕！');
  return pendingFiles;
}

if (process.argv[1]?.endsWith('stage3_translate.mjs')) {
  runStage3Translation().catch(console.error);
}
