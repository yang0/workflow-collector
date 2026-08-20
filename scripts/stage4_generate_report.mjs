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

  // 2. 生成今日实战工作流综合报告至 today/workflow-daily-report.md
  console.log('📝 正在聚合最新实战工作流并生成今日实战报告...');
  try {
    const { generateDailyWorkflowReport } = await import('file:///G:/x-expert/tools/generate_daily_workflow_report.mjs');
    generateDailyWorkflowReport();
  } catch (e) {
    console.warn('⚠️ 生成工作流日报警告:', e.message);
  }

  console.log('🎉 节点 4 报告生成与双索引同步完毕！');
  return { reportPath: TODAY_REPORT_PATH };
}

if (process.argv[1]?.endsWith('stage4_generate_report.mjs')) {
  runStage4GenerateReport().catch(console.error);
}
