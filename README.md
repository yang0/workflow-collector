# workflow-collector

> X (Twitter) 高质量工作流长文自动化采集与精翻一体化 Skill

## 特性

1. **6 组 Grok 提示词检索矩阵**：自动组合中/英/日 3 种语言与 创作/变现 2 大赛道，向 Grok 发送深度检索提示词；
2. **严密排重系统**：自动比对 `workflows-doc/` 历史文档库，已有链接自动跳过；
3. **视觉保真解析**：自动提取文章大图封面、推文中的 4K 视频演示海报与点击播放直达链接、分秒分镜脚本代码块；
4. **Baoyu 出版级精翻**：集成 `baoyu-translate` 方法论，消除翻译腔，保留 100% 媒体与提示词；
5. **双索引自适应维护**：自动归类并刷新 `workflows-doc/INDEX.md` 与 `workflows-doc/LATEST_100.md`。

## 安装与挂载

```bash
# 挂载到 Antigravity CLI skills
New-Item -ItemType Junction -Path "C:\Users\yang0\.gemini\antigravity-cli\skills\workflow-collector" -Target "E:\projectHome\workflow-collector"
```

## 使用方法

```bash
# 运行全量 6 组提示词检索矩阵
node scripts/collector.mjs --all

# 指定单组语言或赛道
node scripts/collector.mjs --lang en --type create

# 预览 Grok 搜索结果（不落盘）
node scripts/collector.mjs --dry-run
```

## 开源协议

MIT
