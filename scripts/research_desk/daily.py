"""Choose at most one brief per new digest edition. Run from the repository root."""
import argparse
from html import escape
import json
import os
from pathlib import Path
import re

BRIEFS = Path("tools/research-desk/_briefs")
ID = r"[0-9]{4}\.[0-9]{4,5}"


def status(name, value):
    if path := os.environ.get("GITHUB_OUTPUT"):
        with open(path, "a", encoding="utf-8") as out:
            print(f"{name}={value}", file=out)


def note(message):
    print(message, flush=True)
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as out:
            print(message + "\n", file=out)


def metadata(text):
    if not text.startswith("---\n"):
        return {}
    head = text.split("\n---\n", 1)[0]
    # Only read simple machine-written identifiers, never interpret YAML tags.
    return dict(re.findall(r'^([a-z_]+):\s*"?([\w.-]+)"?\s*$', head, re.M))


def previous_edition(briefs):
    days = []
    for file in briefs.glob("*.md"):
        meta = metadata(file.read_text(encoding="utf-8"))
        if meta.get("generator") == "research-desk-daily":
            days.append(meta["digest_date"])
    return max(days, default="")


def shortlist(rows, watermark):
    day = max((r["day"] for r in rows), default="")
    return [r for r in rows if r["day"] == day][:10] if day > watermark else []


def prepare(work):
    from source import discover
    rows = shortlist(discover(BRIEFS), previous_edition(BRIEFS))
    work.mkdir(parents=True, exist_ok=True)
    (work / "choices.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    status("available", str(bool(rows)).lower())
    note(f"选题库 {rows[0]['day']}：按相关性检查前 {len(rows)} 篇，最多选发一篇。" if rows
         else "未发现比已发布批次更新的合格候选，本次不生成或部署。")


def generate(work):
    from source import fetch_paper, UnusablePaper
    from editor import make_client, generate_brief, Rejected
    complete, rejections = make_client(), []
    for row in json.loads((work / "choices.json").read_text(encoding="utf-8")):
        ident = row["id"]
        print(f"Checking arXiv:{ident}", flush=True)
        try:
            paper = fetch_paper(row)
        except UnusablePaper as exc:
            print(f"Skip {ident}: {exc}", flush=True)
            continue
        try:
            text = generate_brief(paper, complete)
        except Rejected as exc:
            print(f"Skip {ident}: {exc}", flush=True)
            rejections.append((ident, str(exc)))
            if len(rejections) >= 3:
                break
            continue
        output = work / "draft"
        output.mkdir(exist_ok=True)
        filename = f"arxiv-{ident.replace('.', '-')}.md"
        (output / filename).write_text(text, encoding="utf-8")
        status("ready", "true")
        note(f"已生成 {row['day']} 批次 [arXiv:{ident}]({paper['source']}) 的中文简报。")
        return
    if rejections:
        note("以下作者稿未通过核验，本批次没有发布：\n\n" + "\n".join(
            f"- arXiv:{ident}：<code>{escape(reason)}</code>" for ident, reason in rejections))
        raise SystemExit(f"检查了 {len(rejections)} 篇作者稿，均未通过稿件核验；没有发布。")
    note("候选缺少可核对的作者 HTML 正文，本次不发布。")


def install(drafts, briefs=BRIEFS):
    files = list(drafts.iterdir())
    if len(files) != 1:
        raise ValueError("Expected one generated brief")
    p = files[0]
    if p.is_symlink() or not p.is_file() or p.stat().st_size > 50_000:
        raise ValueError("Invalid brief artifact")
    text = p.read_text(encoding="utf-8")
    meta = metadata(text)
    ident = meta.get("arxiv_id", "")
    slug = "arxiv-" + ident.replace(".", "-")
    if not (re.fullmatch(ID, ident) and meta.get("generator") == "research-desk-daily"
            and re.fullmatch(r"\d{4}-\d{2}-\d{2}", meta.get("digest_date", ""))
            and meta.get("slug") == slug and p.name == slug + ".md"):
        raise ValueError("Inconsistent article identifiers in artifact")
    dest = briefs / p.name
    if dest.exists():
        if dest.read_bytes() != p.read_bytes():
            raise ValueError("An edited article already exists: refusing to replace it")
        return "existing"   # re-run after push but failed Pages dispatch
    if meta["digest_date"] <= previous_edition(briefs) or any(
        re.search(rf"(?<![\d.]){re.escape(ident)}(?:v\d+)?(?![\d.])", f.read_text(encoding="utf-8"))
        for f in briefs.glob("*.md")
    ):
        return "superseded"  # another article or a manual edition won the race
    with dest.open("x", encoding="utf-8") as out:
        out.write(text)
    return "new"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "generate", "install"))
    parser.add_argument("work", type=Path, help="private working directory outside the checkout")
    args = parser.parse_args()
    if args.action == "install":
        result = install(args.work / "draft")
        status("result", result)
        note({"new": "稿件已通过发布前去重。", "existing": "稿件已提交，将重试 Pages 发布。",
              "superseded": "同一篇论文或更新的批次已发布，未覆盖任何现有文章。"}[result])
    else:
        {"prepare": prepare, "generate": generate}[args.action](args.work)
