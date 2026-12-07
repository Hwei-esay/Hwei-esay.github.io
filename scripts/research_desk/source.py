"""Discover physics papers in the desk's selected feed; read evidence only from arXiv.

Remote strings are data, never URLs to follow. Pin the digest snapshot so a record's
line link stays valid after the upstream data branch advances.
"""
from collections import defaultdict, deque
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import json
import os
import re
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from bs4 import BeautifulSoup

REPO = "huangpipip/daily-arXiv-ai-enhanced"
REF_API = f"https://api.github.com/repos/{REPO}/git/ref/heads/data"
ID = r"[0-9]{2}(?:0[1-9]|1[0-2])\.[0-9]{4,5}"
ID_VERSION = rf"({ID})(v[1-9][0-9]*)?"
FILENAME = re.compile(r"(\d{4}-\d\d-\d\d)_AI_enhanced_Chinese\.jsonl")
# Require a relevant primary category AND a topic in the author's title.
PHYSICS = {"cond-mat." + c for c in
           ("mtrl-sci", "mes-hall", "str-el", "supr-con", "dis-nn", "other", "stat-mech")}
TOPICS = [
    (5, r"\b(?:phonons?|lattice dynamics|ferroelectric\w*|antiferroelectric\w*|pyroelectric\w*)\b"),
    (4, r"\b(?:topolog\w*|weyl|berry curvature|quantum metr\w*|chern|dirac|valley hall)\b"),
    (3, r"\b(?:superconduct\w*|spin liquid|magnons?|antiferromagnet\w*|altermagnet\w*)\b"),
    (2, r"\b(?:raman|moir[eé]|kagome|hubbard|phase transitions?|spin waves?|spin orbit)\b"),
]
TOPICS = [(weight, re.compile(pattern, re.I)) for weight, pattern in TOPICS]
# Seven calendar days, at most three posted batches: no unbounded first-run archive import.
LOOKBACK = 7
MAX_BATCHES = 3


class UnusablePaper(ValueError):
    """A candidate is ineligible or lacks a verifiable full-text evidence set."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = build_opener(NoRedirect())
_last_arxiv = 0.0


def _open(req):
    if req.full_url != REF_API:
        return opener.open(req, timeout=30)
    token = os.getenv("GITHUB_TOKEN")
    if token:
        if not re.fullmatch(r"[!-~]+", token):
            raise RuntimeError("Invalid GITHUB_TOKEN format")
        req.add_unredirected_header("Authorization", "Bearer " + token)
    for attempt in range(2):
        try:
            return opener.open(req, timeout=30)
        except HTTPError as e:
            if e.code not in (403, 429):
                raise
            with e:
                remaining = e.headers.get("X-RateLimit-Remaining")
                retry = e.headers.get("Retry-After", "")
                reset = e.headers.get("X-RateLimit-Reset", "")
                if (e.code != 429 and remaining != "0" and not retry
                        and b"rate limit" not in e.read(4096).lower()):
                    raise
            waits = [int(retry)] if retry.isdecimal() else []
            if remaining == "0" and reset.isdecimal():
                waits.append(int(reset) - int(time.time()) + 1)
            wait = max(1, max(waits, default=60))
            if attempt or wait > 60:
                raise RuntimeError(f"GitHub API rate limit for upstream data ref; retry in {wait} seconds") from None
            time.sleep(wait)


def _read(url, limit):
    global _last_arxiv
    if url.startswith("https://arxiv.org/"):
        time.sleep(max(0.0, 3.1 - (time.monotonic() - _last_arxiv)))
        _last_arxiv = time.monotonic()
    req = Request(url, headers={"User-Agent": "Hwei-Research-Desk/1.0 (+https://hwei-esay.github.io/tools/research-desk/)"})
    try:
        with _open(req) as response:
            data = response.read(limit + 1)
    except HTTPError as e:
        if url.startswith("https://arxiv.org/") and e.code in (404, 410):
            raise UnusablePaper("arXiv has no accessible paper at this version") from e
        raise RuntimeError(f"{url}: HTTP {e.code}") from e
    except (TimeoutError, URLError, OSError) as e:
        raise RuntimeError(f"Could not retrieve {url}: {e}") from e
    if len(data) > limit:
        if url.startswith("https://arxiv.org/html/"):
            raise UnusablePaper("arXiv HTML exceeds the evidence reader size limit")
        raise RuntimeError(f"Oversized source file: {url}")
    return data.decode("utf-8")


def _score(title, categories):
    if not categories or categories[0] not in PHYSICS:
        return 0
    return sum(weight for weight, pat in TOPICS if pat.search(title.replace("-", " ")))


def discover(briefs_dir: Path, today: date | None = None) -> list[dict]:
    """Return dated, deduplicated candidates, most recent batch then topic score."""
    if not briefs_dir.is_dir():
        raise FileNotFoundError(briefs_dir)
    ids = set()
    for path in briefs_dir.glob("*.md"):
        ids.update(re.findall(rf"(?<![\d.])({ID})(?:v[1-9]\d*)?(?![\d.])", path.read_text("utf-8")))
    today = today or datetime.now(timezone(timedelta(hours=8))).date()
    sha = json.loads(_read(REF_API, 32000))["object"]["sha"]
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise RuntimeError("Invalid upstream data commit")
    base = f"https://raw.githubusercontent.com/{REPO}/{sha}"
    dates = {date.fromisoformat(m.group(1))
             for line in _read(base + "/assets/file-list.txt", 3_000_000).splitlines()
             if (m := FILENAME.fullmatch(line.strip()))}
    if not dates:
        raise RuntimeError("No Chinese JSONL batches in upstream index")
    days = sorted((d for d in dates if today-timedelta(days=LOOKBACK-1) <= d <= today),
                  reverse=True)[:MAX_BATCHES]
    found = []
    for day in days:
        filename = f"{day.isoformat()}_AI_enhanced_Chinese.jsonl"
        rows = _read(f"{base}/data/{filename}", 8_000_000).splitlines()
        if not any(r.strip() for r in rows):
            raise RuntimeError(f"Listed batch is empty: {filename}")
        for line, raw in enumerate(rows, 1):
            if not raw.strip():
                continue
            row = json.loads(raw)
            title, categories = row["title"], row["categories"]
            if not (isinstance(title, str) and isinstance(categories, list)
                    and all(isinstance(c, str) for c in categories)):
                raise RuntimeError(f"Invalid paper metadata at {filename}:{line}")
            match = re.fullmatch(ID_VERSION, str(row["id"]))
            if not match or match[1] in ids or not _score(title, categories):
                continue
            found.append({"id": match[1], "day": day.isoformat(), "title": title,
                          "categories": categories,
                          "record_url": f"https://github.com/{REPO}/blob/{sha}/data/{filename}#L{line}"})
            ids.add(match[1])
    # Python's stable sort retains the upstream line order as the final tie-break.
    found.sort(key=lambda c: (c["day"], _score(c["title"], c["categories"])), reverse=True)
    return found


def _metadata(raw, ident):
    soup = BeautifulSoup(raw, "html.parser")

    def meta(name):
        item = soup.find("meta", attrs={"name": name})
        return item.get("content", "").strip() if item else ""

    actual_id = meta("citation_arxiv_id")
    if not actual_id:
        raise RuntimeError("Unexpected arXiv abstract page: citation metadata missing")
    if actual_id != ident:
        raise UnusablePaper("arXiv identifier does not match requested record")
    primary = soup.select_one(".primary-subject")
    category = re.search(r"\((cond-mat\.[\w-]+)\)", primary.get_text()) if primary else None
    title = meta("citation_title")
    if not category or not _score(title, [category[1]]):
        raise UnusablePaper("author title or primary arXiv subject outside desk scope")
    history = soup.select_one(".submission-history")
    entries = re.findall(r"\[(v[1-9]\d*)\]\s*(?:\w{3},\s*)?(\d{1,2} [A-Za-z]{3} \d{4})\b",
                         history.get_text(" ", strip=True) if history else "")
    if not entries or entries[0][0] != "v1":
        raise UnusablePaper("missing arXiv submission history")
    version = max((v for v, _ in entries), key=lambda v: int(v[1:]))
    authors = [a.get_text(" ", strip=True) for a in soup.select(".authors a")]
    if not authors or not title:
        raise UnusablePaper("missing author metadata")
    if not soup.select_one(f'a[href$="/html/{ident}{version}"]'):
        raise UnusablePaper("arXiv has no HTML full text for current version")
    if re.search(r"\b(?:has been withdrawn|paper withdrawn|article withdrawn)\b",
                 " ".join(n.get_text(" ", strip=True) for n in soup.select(".comments, .abstract")), re.I):
        raise UnusablePaper("withdrawn paper")
    journal = soup.select_one("td.jref")
    doi = soup.select_one("td.doi a")
    return {"id": ident, "title": title, "authors": authors,
            "published": datetime.strptime(entries[0][1], "%d %b %Y").date().isoformat(),
            "version": version, "source": f"https://arxiv.org/abs/{ident}{version}",
            "fulltext": f"https://arxiv.org/html/{ident}{version}",
            "journal_ref": journal.get_text(" ", strip=True) if journal else "",
            "doi": doi.get_text(" ", strip=True) if doi else ""}


def _plain(node):
    return re.sub(r"\s+", " ", node.get_text("", strip=False)).strip()


def _evidence(raw, fulltext, versioned_id):
    doc = BeautifulSoup(raw, "html.parser")
    marker = doc.select_one("#watermark-tr")
    if not marker and not doc.select_one("article.ltx_document"):
        raise RuntimeError("Unexpected response from arXiv full-text endpoint")
    if not marker or not re.search(r"arXiv:\s*"+re.escape(versioned_id)+r"\b", marker.get_text(), re.I):
        raise UnusablePaper("version of arXiv full text could not be verified")
    article = doc.select_one("article.ltx_document")
    if not article:
        raise UnusablePaper("arXiv HTML has no article body")
    for formula in article.select("math"):
        formula.replace_with(formula.get("alttext") or formula.get_text("", strip=True))
    omit = re.compile(r"\babstract\b|acknowledg|references|bibliography|data availability|appendi[xc]|supplement"
                      r"|author contributions|conflict of interest", re.I)
    sections = {}
    for sec in article.find_all("section"):
        heading = sec.find(re.compile(r"^h[1-6]$"), recursive=False)
        if heading is not None:
            sections[id(sec)] = _plain(heading)
    buckets = defaultdict(list)
    for el in article.select("p.ltx_p, figcaption.ltx_caption"):
        ancestors = [a for a in el.parents if a.name == "section"]
        is_caption = el.name == "figcaption"
        if not ancestors and not is_caption:
            continue
        labels = [sections.get(id(a), "") for a in ancestors] or ["Figures and tables"]
        if not labels[0] or any(omit.search(label) for label in labels):
            continue
        if any("ltx_appendix" in a.get("class", []) or "ltx_bibliography" in a.get("class", [])
               for a in ancestors):
            continue
        anchor_node = el.find_parent("figure") if is_caption else el
        anchor = anchor_node.get("id", "") if anchor_node else ""
        if not re.fullmatch(r"[A-Za-z0-9_.:-]{1,110}", anchor):
            continue
        text = _plain(el)
        if len(text) < 60 or el.find_parent("figcaption") is not None:
            continue
        # Select whole sentences, never silently cut the middle of a quantity or claim.
        if len(text) > 1400:
            cut = list(re.finditer(r"[.!?](?=\s+[A-Z])", text[:1400]))
            if not cut:
                continue
            text = text[:cut[-1].end()]
        if len(text) >= 60:
            label = labels[0]
            kind = ("figure" if is_caption else "intro" if "introduction" in label.lower()
                    else "end" if re.search("conclusion|summary", label, re.I)
                    else "method" if re.search("method|model|framework|computational|experimental setup|theor", label, re.I)
                    else "results")
            buckets[kind].append({"section": label, "text": text, "url": fulltext+"#"+anchor})
    if len(buckets["results"] + buckets["method"]) < 2:
        raise UnusablePaper("insufficient main-body evidence beyond introductory material")
    # Distribute the budget across the paper, not just its first few large paragraphs.
    def spread(items):
        if not items:
            return []
        order = [0, len(items)//2, len(items)-1, len(items)//4, len(items)*3//4, *range(len(items))]
        return [items[i] for i in dict.fromkeys(order)]

    groups = [deque(spread(buckets[k])) for k in ("results", "method", "figure", "intro", "end")]
    result, total = [], 0
    while any(groups) and len(result) < 12:
        for group in groups:
            if group and len(result) < 12:
                item = group.popleft()
                size = len(item["text"])
                if total + size <= 11_000:
                    result.append(dict(id=f"E{len(result)+1}", **item))
                    total += size
    if len(result) < 3:
        raise UnusablePaper("fewer than three citable passages in author full text")
    return result


def fetch_paper(candidate: dict) -> dict:
    ident = candidate["id"]
    if not re.fullmatch(ID, ident):
        raise UnusablePaper("invalid arXiv ID")
    meta = _metadata(_read(f"https://arxiv.org/abs/{ident}", 2_000_000), ident)
    fulltext = meta["fulltext"]
    evidence = _evidence(_read(fulltext, 8_000_000), fulltext, ident+meta["version"])
    return {**candidate, **meta, "evidence": evidence}
