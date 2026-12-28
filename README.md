# Jekyll Personal Website

Also in [https://hwei-esay-github-io.pages.dev](https://hwei-esay-github-io.pages.dev)

一个适合个人长期积累的 Jekyll 站点模板，包含：

- 科研项目与工具导航
- 凝聚态研究简报

## 本地运行

1. 安装 Ruby 3.2+ 和 Bundler
2. 安装依赖

```bash
bundle install
```

3. 启动开发服务

```bash
bundle exec jekyll serve
```

4. 打开浏览器访问

```text
http://127.0.0.1:4000
```

## 结构验证

提交前可以先运行：

```bash
ruby scripts/validate_site_structure.rb
```

这个脚本会检查 `_data/sections.yml`、集合入口页、导航目标和 `collection_key` 是否一致。

## 部署到 GitHub Pages

1. 创建用户名仓库：`Hwei-esay.github.io`
2. 修改 `_config.yml` 里的 `url`、`author`、`social` 等个人信息
3. 提交并 push 到 GitHub

## 内容目录

- `_notes/`：Notes 图文博客，每篇笔记使用独立 Markdown 文件
- `_tutorials/`：保留的教程源文件，不对外发布
- `_data/sections.yml`：站点 section registry，集中维护导航、集合入口和首页展示数量
- `tools/`：随网站发布的独立研究工具
- `CONTEXT.md`：仓库领域语言，方便后续人工和 AI agent 理解架构

## 发布 Notes

参考 `_notes/interference.md` 新建 `_notes/英文短名.md`，发布地址为 `/notes/英文短名/`。填写 `title`、`date`、`description`，可选 `topic`、`image`、`image_alt` 和 `caption`。列表按日期倒序排列。题图推荐 2:1，图和视频放进 `assets/notes/英文短名/`，正文引用站内资源时使用 `relative_url`。

标题自动作为一级标题，正文用 `##` 和 `###` 分节。目录收录 H1 至 H3，较小屏幕上点「目录」展开。视频使用原生播放控件，配封面和文字说明。

## 发布研究简报

在 `tools/research-desk/_briefs/` 中复制一篇 Markdown 稿件，保留字段并把文件名和 `slug` 一起改为新的文章标识。用原论文在线发表日填写 `published`。标题用陈述句写出受到证据支持的结论。正文依次使用 `## 摘要`、`## 研究背景`、`## 研究内容` 和 `## 结果分析`。摘要只写一个普通文本段落，构建时同时用在文章开头和列表，不必另填 `summary`。旧稿仅有 YAML `summary` 时仍可使用。

没有合适的封面时，`cover` 留空；有封面时将图片放入 `figures/`，填写路径、替代文本和图注。正文内的图片使用相对于下载稿的 `../figures/文件名`。

运行 `bundle exec jekyll serve` 后打开 `/tools/research-desk/`。首页把论文发表日期最新的一篇列为「焦点论文」，其余条目归入「论文与笔记」。切换栏目或搜索时，所有匹配稿件均在同一列表展示。构建同时生成离线文章索引、原始 Markdown 下载和编辑手册网页。编辑规范保存在 `tools/research-desk/editorial-guide.md`。

### 每日自动选编

[Daily research briefs](https://github.com/Hwei-esay/Hwei-esay.github.io/actions/workflows/research-desk-daily.yml) 每天北京时间 **18:17** 检查[选题库](https://hwei-esay.github.io/daily-arXiv-ai-enhanced/)的默认中文归档。每个新批次最多发一篇。优先考虑与研究台相关的凝聚态论文；已有人编稿或自动稿的 arXiv 编号不会再次刊登。上游休刊时不重复发旧批次。

工作流从 arXiv 作者 HTML 正文选取带锚点的证据并编号。模型选择编号，程序从原文取回对应引文，用于核对中文稿的数值、单位和结论。写稿与复核均在 GitHub 运行器内完成，不需要另配密钥。科学证据不足时，改选候选或不发布。自动稿区分 arXiv 首次提交日和论文库收录日；各节链接指向原文。工作流只新增 Markdown，不覆盖已有稿件。

- **手动试跑**：打开上述 Actions 页面 → **Run workflow**。取消勾选「发布至研究台」，即可从本次运行的 **Artifacts → research-brief** 下载预览稿，有效期 7 天。
- **查看发布**：选编成功后，机器人提交新稿，再调用已有的 [Pages 工作流](https://github.com/Hwei-esay/Hwei-esay.github.io/actions/workflows/jekyll.yml)部署最新的 master。无新候选时不提交、不部署。
- **处理失败**：在运行摘要和失败步骤中区分取源、模型、稿件核验或发布错误。网络或发布中断可重跑失败任务；若仅 Pages 构建失败，重跑对应 Pages 工作流即可。暂停每日更新时，在选编工作流菜单中选择 **Disable workflow**，不影响已上线内容。
