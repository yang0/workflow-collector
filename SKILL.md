---
name: workflow-collector
description: >-
  用于自动化检索、采集与精翻 X (Twitter) 上的高质量长文工作流。支持向 Grok 自动化发送 6 组检索矩阵（中文/英文/日文 × 创作/变现），
  自动排重已有库，提取全视觉媒体（封面图、视频海报、推文卡片、分秒脚本代码块），并结合 baoyu-translate 进行出版级汉化落盘与双索引维护。
version: 1.0.0
metadata:
  openclaw:
    homepage: https://github.com/yang0/workflow-collector
    requires:
      anyBins:
        - node
        - bun
---

# Workflow Collector (工作流采集与精翻 Skill)

自动化采集 X（Twitter）高质量长文工作流并结合 `baoyu-translate` 汉化入库的一体化 Skill。

## 核心功能与工作流程

1. **Grok 6 组检索矩阵轮询**：
   - 自动向 Grok CDP 发送 6 次深度检索：
     - 中文区 × 创作 (`x=中文, y=创作`)
     - 中文区 × 变现 (`x=中文, y=变现`)
     - 英文区 × 创作 (`x=英文, y=创作`)
     - 英文区 × 变现 (`x=英文, y=变现`)
     - 日文区 × 创作 (`x=日文, y=创作`)
     - 日文区 × 变现 (`x=日文, y=变现`)
2. **严密排重**：比对 `workflows-doc/` 历史文档库，已有链接自动跳过；
3. **视觉保真提取**：
   - 提取文章顶部宽幅封面；
   - 提取嵌入推文中的 4K 视频演示封面帧（`amplify_video_thumb`）并生成点击播放直达链接；
   - 模拟点击 `Show more` 展开数千字符的完整提示词；
   - 自动转义 `<sound effects>` 等音频语法标签，防止 HTML 解析瘫痪；
4. **Baoyu 出版级精翻**：对英文、日文长文调用 `baoyu-translate` 翻译方法论，去除翻译腔，保留 100% 媒体与提示词；
5. **分类双索引自适应维护**：自动归类并刷新 `workflows-doc/INDEX.md` 与 `workflows-doc/LATEST_100.md`。

## CLI 命令速查

```bash
# 全量执行 6 组矩阵检索、排重抓取与翻译
node scripts/collector.mjs --all

# 指定单组语言与赛道测试
node scripts/collector.mjs --lang en --type create

# 仅测试 Grok 检索返回链接（不抓取正文）
node scripts/collector.mjs --dry-run
```
