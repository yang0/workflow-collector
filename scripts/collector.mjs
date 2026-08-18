#!/usr/bin/env node
/**
 * collector.mjs — 自媒体与一人公司高质量工作流总控生产引擎
 *
 * 串联 4 大核心阶段：
 *   1. 链接采集去重 (Grok 6 组检索矩阵 + X 个人书签全量排重)
 *   2. 文章串行高保真下载 (18 阶滚动、评论区提取、无截断原标题)
 *   3. Baoyu 出版级精翻 (无机翻腔、100% 提示词与媒体保留)
 *   4. 实战报告生成与双索引同步 (4 维实战格式 + INDEX / LATEST_100)
 */

import { runStage1CollectLinks } from './stage1_collect_links.mjs';
import { runStage2SequentialDownload } from './stage2_download_articles.mjs';
import { runStage3Translation } from './stage3_translate.mjs';
import { runStage4GenerateReport } from './stage4_generate_report.mjs';

function parseArgs(args) {
  const opts = {
    all: false,
    stage: null,
    grok: true,
    bookmarks: true,
    dryRun: false,
    skipTranslate: false
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--all' || a === '-a') opts.all = true;
    else if (a === '--stage' || a === '-s') opts.stage = parseInt(args[++i], 10);
    else if (a === '--grok-only') { opts.grok = true; opts.bookmarks = false; }
    else if (a === '--bookmarks-only') { opts.grok = false; opts.bookmarks = true; }
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--skip-translate') opts.skipTranslate = true;
    else if (a === '--help' || a === '-h') {
      console.log(`
用法: workflow-collector [选项]

选项:
  --all, -a            串行运行全部 4 个节点（采集 -> 下载 -> 精翻 -> 出报告）
  --stage, -s <1-4>    独立运行指定阶段：
                         1: 链接采集与去重 (Grok + X书签)
                         2: 文章串行高保真下载 (18阶滚动+评论区提取)
                         3: Baoyu 出版级精翻
                         4: 实战报告生成与双索引同步
  --grok-only          阶段 1 仅采集 Grok 检索矩阵
  --bookmarks-only     阶段 1 仅采集 X 个人书签与文件夹
  --skip-translate     跳过阶段 3 翻译直接出报告
  --dry-run            测试模式，不落盘
      `);
      process.exit(0);
    }
  }

  if (!opts.all && !opts.stage) {
    opts.all = true; // 默认全量跑
  }

  return opts;
}

async function main() {
  const args = process.argv.slice(2);
  const opts = parseArgs(args);

  console.log(`\n====================================================`);
  console.log(`🚀 [Workflow Collector 总控] 启动工作流内容引擎`);
  console.log(`====================================================`);

  const startTime = Date.now();

  try {
    // 节点 1：链接采集与去重
    if (opts.all || opts.stage === 1) {
      console.log('\n▶ [节点 1/4] 开始执行链接采集与全域排重...');
      await runStage1CollectLinks(opts);
    }

    // 节点 2：文章串行高保真下载
    if (opts.all || opts.stage === 2) {
      console.log('\n▶ [节点 2/4] 开始执行文章串行高保真下载...');
      await runStage2SequentialDownload(opts);
    }

    // 节点 3：Baoyu 出版级精翻
    if ((opts.all && !opts.skipTranslate) || opts.stage === 3) {
      console.log('\n▶ [节点 3/4] 开始执行 Baoyu 出版级精翻...');
      await runStage3Translation(opts);
    }

    // 节点 4：实战报告生成与双索引同步
    if (opts.all || opts.stage === 4) {
      console.log('\n▶ [节点 4/4] 开始生成今日实战报告与同步双索引...');
      await runStage4GenerateReport(opts);
    }

    const costSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n====================================================`);
    console.log(`🎉 [全流程执行完毕] 耗时 ${costSec} 秒，全部工作流已安全落盘并索引！`);
    console.log(`====================================================\n`);

  } catch (err) {
    console.error('\n❌ [总控运行失败]:', err);
    process.exit(1);
  }
}

main();
