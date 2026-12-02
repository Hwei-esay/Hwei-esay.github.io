"use strict";

const byId = (id) => document.getElementById(id);
const storageKey = "hwei.researchdesk.saved.v1";
const byRoute = new Map(articles.map((article) => ["#/article/" + encodeURIComponent(article.id), article]));
function savedIds() {
  try {
    const ids = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(ids)) return new Set(ids);
  } catch { /* The desk can be read without browser storage. */ }
  return new Set();
}
let bookmarks = savedIds();
let category = "all", reading = null, noteURL = null;
let feedScroll = 0, feedbackTimer;
function escapeText(value) {
  const escaped = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, c => escaped[c]);
}

const shortJournal = {
  "Nature Communications": "Nat. Commun.", "Physical Review B": "Phys. Rev. B",
  "Journal of the Physical Society of Japan": "J. Phys. Soc. Jpn."
};

function scientific(text) {
  return escapeText(text).replace(/(\d+(?:\.\d+)? (?:μm|mm|meV|eV|V|K|THz))\b/g, '<span class="nowrap">$1</span>');
}

function title(article) {
  return scientific(article.title).replace(/(特征|LiIO₃|Weyl)/g, '<span class="nowrap">$1</span>');
}

function linkAttrs(article) {
  return 'data-open="' + escapeText(article.id) + '" href="#/article/' + encodeURIComponent(article.id) + '"';
}

function meta(a, compact = false) {
  const dot = '<i class="dot" aria-hidden="true"></i>';
  const label = (compact && shortJournal[a.label]) || a.label;
  return '<div class="meta"><span>' + escapeText(a.categoryLabel) + '</span>' + dot +
    '<span class="journal">' + escapeText(label) + '</span>' + dot +
    '<time datetime="' + escapeText(a.date) + '">' + escapeText(a.date.replaceAll("-", ".")) + '</time>' +
    (compact && bookmarks.has(a.id) ? '<span class="saved-mark">已收藏</span>' : '') + '</div>';
}

function entry(a) {
  const link = linkAttrs(a);
  return '<article class="entry"><a ' + link + '>' + meta(a, true) + '<h3>' + title(a) +
    '</h3><p class="desk-abstract">' + scientific(a.summary) + '</p></a>' +
    (a.cover ? '<a ' + link + ' aria-hidden="true" tabindex="-1"><img src="' + escapeText(a.cover) + '" alt=""></a>' : '') +
    '</article>';
}

function renderLead(a) {
  const lead = byId("lead");
  lead.hidden = !a;
  if (!a) return;
  lead.classList.toggle("text-only", !a.cover);
  const link = linkAttrs(a);
  lead.innerHTML = '<div class="leadtext"><div class="eyebrow">焦点论文</div><h2><a ' + link + '>' +
    title(a) + '</a></h2><p>' + scientific(a.summary) + '</p>' + meta(a) + '</div>' +
    (a.cover ? '<figure><a ' + link + ' aria-label="阅读焦点论文"><img src="' + escapeText(a.cover) +
      '" alt="' + escapeText(a.coverAlt) + '"></a><figcaption>' + escapeText(a.caption) + '</figcaption></figure>' : '');
}

function renderFeed() {
  const query = byId("search-input").value.trim().toLocaleLowerCase();
  const onlySaved = byId("saved-only").checked;
  const feature = category === "all" && !query && !onlySaved ? articles.find(a => a.source) : null;
  renderLead(feature);
  const visible = articles.filter(a => a !== feature && (category === "all" || a.category === category) &&
    (!onlySaved || bookmarks.has(a.id)) && [a.title, a.summary, a.field, a.label, a.categoryLabel, a.date]
      .some(value => value.toLocaleLowerCase().includes(query)));
  const tab = document.querySelector(".tabs [aria-pressed=true]");
  byId("list-title").textContent = query ? "搜索结果" : onlySaved ? "我的收藏" : category === "all" ? "论文与笔记" : tab.textContent;
  byId("count").textContent = visible.length + " 篇";
  byId("feed-entries").innerHTML = visible.map(entry).join("");
  byId("feed-empty").hidden = visible.length > 0 || Boolean(feature);
  byId("feed-empty").textContent = onlySaved && !bookmarks.size ? "还没有收藏的文章" : "没有符合条件的文章";
}

function showSearch(open, focus = true) {
  document.querySelector(".navinner").classList.toggle("searching", open);
  byId("search-open").setAttribute("aria-expanded", String(open));
  if (!open) {
    byId("search-input").value = "";
    byId("saved-only").checked = false;
    renderFeed();
  }
  if (focus) {
    const target = !open && byId("search-open").offsetWidth ? "search-open" : "search-input";
    byId(target).focus();
  }
}

function updateSaveButton() {
  const saved = bookmarks.has(reading.id), button = byId("reader-save");
  button.setAttribute("aria-pressed", String(saved));
  button.setAttribute("aria-label", saved ? "取消收藏" : "收藏文章");
  button.querySelector("span").textContent = saved ? "已收藏" : "收藏";
}

function notify(text) {
  clearTimeout(feedbackTimer);
  byId("feedback").textContent = text;
  feedbackTimer = setTimeout(() => { byId("feedback").textContent = ""; }, 3000);
}

function noteMarkdown(a) {
  return "# " + a.title + "\n\n## 摘要\n\n" + a.summary + "\n\n" +
    a.sections.map(([h,p]) => "## " + h + "\n\n" + p).join("\n\n") +
    (a.takeaway ? "\n\n" + a.takeaway : "") +
    (a.reference ? "\n\n[参考论文](" + a.reference + ")" : "") + "\n";
}

function renderStory(a) {
  const paper = byId("reader-paper"), download = byId("reader-download");
  paper.hidden = !(a.source || a.reference);
  paper.textContent = a.source ? "阅读论文原文" : "阅读参考论文";
  if (!paper.hidden) paper.href = a.source || a.reference;
  if (!a.markdown) noteURL = URL.createObjectURL(new Blob([noteMarkdown(a)], {type: "text/markdown;charset=utf-8"}));
  download.href = a.markdown || noteURL;
  download.download = a.id + ".md";
  const cover = a.cover ? '<figure><img class="cover" src="' + escapeText(a.cover) +
    '" alt="' + escapeText(a.coverAlt) + '"><figcaption>' + escapeText(a.caption) + '</figcaption></figure>' : '';
  const body = a.bodyHtml ?? a.sections.map(([h,p]) =>
    '<h2>' + escapeText(h) + '</h2><p>' + escapeText(p) + '</p>').join("") +
    (a.takeaway ? '<p>' + escapeText(a.takeaway) + '</p>' : '');
  byId("story").innerHTML = meta(a) + '<h1 id="story-title" tabindex="-1">' + title(a) +
    '</h1><section class="abstract" aria-label="摘要"><strong>摘要</strong><p class="summary">' +
    scientific(a.summary) + '</p></section>' + cover + '<div class="prose">' + body + '</div>';
  updateSaveButton();
}

function syncView(initial = false) {
  const previous = reading;
  if (noteURL) { URL.revokeObjectURL(noteURL); noteURL = null; }
  reading = byRoute.get(location.hash) || null;
  document.body.classList.toggle("in-reader", Boolean(reading));
  byId("mast-title").setAttribute("role", reading ? "presentation" : "heading");
  byId("reader").hidden = !reading;
  byId("feed").hidden = Boolean(reading);
  byId("feedback").textContent = "";
  document.title = (reading ? reading.title : "凝聚态研究台") + " · Hwei’s Signals";
  if (reading) {
    renderStory(reading);
    window.scrollTo(0, 0);
    if (!initial) byId("story-title").focus({preventScroll:true});
    return;
  }
  if (location.hash === "#/saved") {
    showSearch(true, false);
    byId("saved-only").checked = true;
  }
  if (location.hash && location.hash !== "#/research") {
    history.replaceState(null, "", location.pathname + location.search);
  }
  renderFeed();
  if (previous) {
    window.scrollTo(0, feedScroll);
    const opener = [...byId("feed").querySelectorAll("[data-open]")].find(a => a.dataset.open === previous.id);
    (opener || byId("mast-title")).focus({preventScroll:true});
  }
}

byId("feed").addEventListener("click", (event) => {
  const link = event.target.closest("a[data-open]");
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  feedScroll = window.scrollY;
  history.pushState({researchFrom:"feed"}, "", link.hash);
  syncView();
});
window.addEventListener("hashchange", () => syncView());
byId("reader-back").addEventListener("click", event => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  if (history.state?.researchFrom === "feed") history.back();
  else { history.replaceState(null, "", location.pathname + location.search); syncView(); }
});
document.querySelector(".tabs").addEventListener("click", event => {
  const tab = event.target.closest("button[data-category]");
  if (!tab) return;
  category = tab.dataset.category;
  document.querySelectorAll("[data-category]").forEach(b => b.setAttribute("aria-pressed", String(b === tab)));
  renderFeed();
});
byId("search-open").addEventListener("click", () => showSearch(byId("search-open").getAttribute("aria-expanded") !== "true"));
byId("search-input").addEventListener("input", renderFeed);
byId("search-row").addEventListener("keydown", e => { if (e.key === "Escape") showSearch(false); });
byId("saved-only").addEventListener("change", renderFeed);
byId("reader-save").addEventListener("click", () => {
  if (!reading) return;
  const next = new Set(bookmarks), saving = !next.has(reading.id);
  if (saving) next.add(reading.id); else next.delete(reading.id);
  try { localStorage.setItem(storageKey, JSON.stringify([...next])); }
  catch { notify("当前浏览器无法保存收藏"); return; }
  bookmarks = next;
  updateSaveButton();
  notify(saving ? "已存入本机收藏" : "已取消收藏");
});
byId("reader-share").addEventListener("click", async () => {
  if (!reading) return;
  try {
    if (navigator.share) await navigator.share({title: reading.title, url: location.href});
    else { await navigator.clipboard.writeText(location.href); notify("已复制文章链接"); }
  } catch (error) { if (error.name !== "AbortError") notify("可复制地址栏中的文章链接"); }
});
syncView(true);

if (window.isSecureContext && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* Reading still works online. */ });
  }, {once:true});
}
