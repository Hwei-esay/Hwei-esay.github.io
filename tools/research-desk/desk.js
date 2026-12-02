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

function entry(article) {
  const [year, month, day] = article.date.split("-");
  const title = escapeText(article.title);
  return '<article class="entry"><a class="entry-open" data-open="' + escapeText(article.id) +
    '" href="#/article/' + encodeURIComponent(article.id) + '" aria-label="阅读：' + title +
    '"><time class="date" datetime="' + escapeText(article.date) + '"><span class="day">' + day +
    '</span><span>' + month + '</span></time><span class="entry-copy"><span class="entry-title">' +
    title + '</span><span class="entry-meta">' + escapeText(article.categoryLabel) + ' · ' + year +
    (bookmarks.has(article.id) ? ' · 已收藏' : '') + '</span><span class="entry-deck">' +
    escapeText(article.summary) + '</span></span>' +
    (article.cover ? '<img class="entry-thumb" src="' + escapeText(article.cover) + '" alt="">' : '') +
    '</a></article>';
}

function renderFeed() {
  const query = byId("search-input").value.trim().toLocaleLowerCase();
  const onlySaved = byId("saved-only").checked;
  const visible = articles.filter(a => (category === "all" || a.category === category) &&
    (!onlySaved || bookmarks.has(a.id)) && [a.title, a.summary, a.field, a.label, a.categoryLabel, a.date]
      .some(value => value.toLocaleLowerCase().includes(query)));
  const papers = visible.filter(a => a.source), notes = visible.filter(a => !a.source);
  byId("feed-entries").innerHTML = papers.map(entry).join("") +
    (notes.length ? '<div class="archive-label">编辑部笔记</div>' + notes.map(entry).join("") : '');
  byId("feed-empty").hidden = visible.length > 0;
  byId("feed-empty").textContent = onlySaved && !bookmarks.size ? "还没有收藏的文章" : "没有符合条件的文章";
}

function showSearch(open, focus = true) {
  byId("search-row").hidden = !open;
  byId("search-open").setAttribute("aria-expanded", String(open));
  if (!open) {
    byId("search-input").value = "";
    byId("saved-only").checked = false;
    renderFeed();
  }
  if (focus) byId(open ? "search-input" : "search-open").focus();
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
  byId("reader-label").textContent = a.title;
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
  byId("story").innerHTML = '<h1 id="story-title" tabindex="-1">' + escapeText(a.title) +
    '</h1><div class="story-meta"><time datetime="' + escapeText(a.date) + '">' + escapeText(a.date) +
    '</time><span>' + escapeText(a.categoryLabel) + '</span><span>' + escapeText(a.label) +
    '</span></div><section class="abstract" aria-labelledby="abstract-title"><h2 id="abstract-title">摘要</h2>' +
    '<p class="summary">' + escapeText(a.summary) + '</p></section>' + cover + '<div class="prose">' + body + '</div>';
  updateSaveButton();
}

function syncView(initial = false) {
  const previous = reading;
  if (noteURL) { URL.revokeObjectURL(noteURL); noteURL = null; }
  reading = byRoute.get(location.hash) || null;
  byId("desk").classList.toggle("reading", Boolean(reading));
  byId("reader").hidden = !reading;
  byId("feed").hidden = Boolean(reading);
  byId("feedback").textContent = "";
  document.title = (reading ? reading.title : "科研头条") + " · Hwei’s Signals";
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
    const opener = [...byId("feed-entries").querySelectorAll("[data-open]")].find(a => a.dataset.open === previous.id);
    (opener || byId("feed-title")).focus({preventScroll:true});
  }
}

byId("feed-entries").addEventListener("click", (event) => {
  const link = event.target.closest("a[data-open]");
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  feedScroll = window.scrollY;
  history.pushState({researchFrom:"feed"}, "", link.hash);
  syncView();
});
window.addEventListener("hashchange", () => syncView());
byId("reader-back").addEventListener("click", () => {
  if (history.state?.researchFrom === "feed") history.back();
  else { history.replaceState(null, "", location.pathname + location.search); syncView(); }
});
document.querySelector(".categories").addEventListener("click", event => {
  const tab = event.target.closest("button[data-category]");
  if (!tab) return;
  category = tab.dataset.category;
  document.querySelectorAll("[data-category]").forEach(b => b.setAttribute("aria-pressed", String(b === tab)));
  renderFeed();
});
byId("search-open").addEventListener("click", () => showSearch(byId("search-row").hidden));
byId("search-close").addEventListener("click", () => showSearch(false));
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
