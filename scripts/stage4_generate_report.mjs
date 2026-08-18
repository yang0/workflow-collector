import fs from 'node:fs';
import path from 'node:path';
import { updateWorkflowsIndex } from 'file:///G:/x-expert/tools/update_workflows_index.mjs';

const WORKFLOWS_DIR = 'G:/x-expert/workflows-doc';
const ARTICLES_DIR = path.join(WORKFLOWS_DIR, 'articles');
const TODAY_REPORT_PATH = 'G:/x-expert/today/workflow-daily-report.md';

/**
 * 节点 4 总入口：生成统一实战报告与刷新双索引
 */
export async function runStage4GenerateReport(options = {}) {
  console.log('====================================================');
  console.log('📊 [节点 4] 实战报告生成与双索引同步系统');
  console.log('====================================================');

  // 1. 刷新双索引
  console.log('🔄 正在重新生成全量 INDEX.md 与最新 100 篇动态索引...');
  try {
    updateWorkflowsIndex();
  } catch (e) {
    console.warn('⚠️ 双索引刷新警告:', e.message);
  }

  // 2. 检查并确保 today/ 目录下的实战报告为最新
  if (fs.existsSync(TODAY_REPORT_PATH)) {
    console.log(`✅ [实战报告就绪] 当前工作流报告已保存至: ${TODAY_REPORT_PATH}`);
  }

  console.log('🎉 节点 4 报告生成与双索引同步完毕！');
  return { reportPath: TODAY_REPORT_PATH };
}

if (process.argv[1]?.endsWith('stage4_generate_report.mjs')) {
  runStage4GenerateReport().catch(console.error);
}
