# frozen_string_literal: true

# The site and standalone preview use the same compiler. The source Markdown is
# also copied verbatim, so the reader can save it with its original metadata.
require "fileutils"
require "json"
require "yaml"
require "date"
require "kramdown"
require "kramdown-parser-gfm"

module ResearchDesk
  ROOT = "tools/research-desk"
  CATEGORIES = { "实验进展" => "experiment", "理论计算" => "theory", "方法笔记" => "method" }.freeze

  def self.html(markdown)
    Kramdown::Document.new(markdown, input: "GFM", hard_wrap: false,
                           syntax_highlighter: nil).to_html
  end

  def self.build(src, out)
    FileUtils.mkdir_p(File.join(out, "briefs"))
    entries = Dir[File.join(src, "_briefs", "*.md")].sort.map do |path|
      raw = File.read(path, encoding: "UTF-8")
      parts = raw.match(/\A---\r?\n(.*?)\r?\n---\r?\n(.*)\z/m) or raise "Missing front matter: #{path}"
      m = YAML.safe_load(parts[1], permitted_classes: [Date])
      id = m.fetch("slug")
      unless id == File.basename(path, ".md") && id.match?(/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/)
        raise "Slug must match its filename: #{path}"
      end
      category = m.fetch("category")
      cover = m.fetch("cover", "").to_s
      raise "Missing cover for #{id}: #{cover}" unless cover.empty? || File.file?(File.join(src, cover))

      markdown = "briefs/#{id}.md"
      File.write(File.join(out, markdown), raw)
      {
        id: id, title: m.fetch("title"), date: Date.iso8601(m.fetch("published").to_s).iso8601,
        category: CATEGORIES.fetch(category), categoryLabel: category, label: m.fetch("journal"),
        field: m.fetch("field", ""), summary: m.fetch("summary"), cover: cover,
        coverAlt: m.fetch("coverAlt", ""), caption: m.fetch("caption", ""),
        # Downloads sit in briefs/, but the browser article is at the desk root.
        bodyHtml: html(parts[2]).gsub(%r{(src|href)="\.\./figures/}, '\1="figures/'),
        source: m.fetch("source"), markdown: markdown
      }
    end
    entries.sort_by! { |entry| [entry[:date], entry[:id]] }.reverse!
    File.write(File.join(out, "briefs.js"), "const deskBriefs = #{JSON.generate(entries)};\n")

    guide = File.read(File.join(src, "editorial-guide.md"), encoding: "UTF-8")
    File.write(File.join(out, "guide.html"), <<~HTML)
      <!doctype html>
      <html lang="zh-CN">
      <head>
        <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>科研简报怎么编 · 科研编辑台</title><link rel="stylesheet" href="desk.css">
      </head>
      <body><main class="guide-page">
        <nav aria-label="编辑手册导航"><a href="./">返回科研编辑台</a><a href="editorial-guide.md" download>下载 Markdown</a></nav>
        <article class="prose">#{html(guide)}</article>
      </main></body></html>
    HTML
  end
end

if defined?(Jekyll::Hooks)
  Jekyll::Hooks.register :site, :post_write do |site|
    ResearchDesk.build(site.in_source_dir(ResearchDesk::ROOT), site.in_dest_dir(ResearchDesk::ROOT))
  end
elsif $PROGRAM_NAME == __FILE__
  destination = ARGV.fetch(0) { abort "Usage: bundle exec ruby _plugins/research_desk.rb DEST_SITE_ROOT" }
  ResearchDesk.build(File.expand_path("../#{ResearchDesk::ROOT}", __dir__),
                     File.expand_path(ResearchDesk::ROOT, destination))
end
