# Jekyll Personal Website

Also in [https://hwei-esay-github-io.pages.dev](https://hwei-esay-github-io.pages.dev)

一个适合个人长期积累的 Jekyll 站点模板，包含：

- 短博客
- 感悟短句
- 教程沉淀
- 学术报告笔记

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

- `_posts/`：博客
- `_moments/`：短句感悟
- `_tutorials/`：教程笔记
- `_academia/`：学术报告笔记
- `_skills/`：可复用 AI skills 记录
- `_data/sections.yml`：站点 section registry，集中维护导航、集合入口和首页展示数量
- `tools/`：随网站发布的独立研究工具
- `CONTEXT.md`：仓库领域语言，方便后续人工和 AI agent 理解架构

## 发布研究简报

在 `tools/research-desk/_briefs/` 中复制一篇 Markdown 稿件，保留字段并把文件名和 `slug` 一起改为新的文章标识。用原论文在线发表日填写 `published`。标题用陈述句写出受到证据支持的结论。正文依次使用 `## 摘要`、`## 研究背景`、`## 研究内容` 和 `## 结果分析`。摘要只写一个普通文本段落，构建时同时用在文章开头和列表，不必另填 `summary`。旧稿仅有 YAML `summary` 时仍可使用。

没有合适的封面时，`cover` 留空；有封面时将图片放入 `figures/`，填写路径、替代文本和图注。正文内的图片使用相对于下载稿的 `../figures/文件名`。

运行 `bundle exec jekyll serve` 后打开 `/tools/research-desk/`。首页把论文发表日期最新的一篇列为「焦点论文」，其余条目归入「论文与笔记」。切换栏目或搜索时，所有匹配稿件均在同一列表展示。构建同时生成离线文章索引、原始 Markdown 下载和编辑手册网页。编辑规范保存在 `tools/research-desk/editorial-guide.md`。
