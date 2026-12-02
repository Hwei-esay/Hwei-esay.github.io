"use strict";

const byId = (id) => document.getElementById(id);
const storageKey = "hwei.researchdesk.saved.v1";
const articleById = new Map(articles.map((article) => [article.id, article]));
const routes = { home: "#/home", feed: "#/research", services: "#/services",
  messages: "#/messages", library: "#/saved" };
const panels = Object.keys(routes);
const panelByRoute = new Map(Object.entries(routes).map(([panel, hash]) => [hash, panel]));
const articleByRoute = new Map(articles.map((article) => ["#/article/" + encodeURIComponent(article.id), article]));

function initialBookmarks() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

let bookmarks = new Set(initialBookmarks());
let tab = "feed";
let category = "all";
let reading = null;
let previousScroll = 0;
let previousOpener = null;
let previousTab = "feed";
let displayedHash;
let toastTimer;

function escapeText(value) {
  const encoded = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (character) => encoded[character]);
}

function icon(name) {
  return '<svg class="icon" aria-hidden="true"><use href="#' + name + '"/></svg>';
}

function entry(article, withRemove = false) {
  const id = escapeText(article.id);
  const title = escapeText(article.title);
  const [, month, day] = article.date.split("-");
  return '<article class="entry"><button type="button" class="entry-open" data-open="' + id +
    '" aria-label="阅读：' + title + '"><time class="date" datetime="' + escapeText(article.date) +
    '" aria-hidden="true"><span class="day">' + escapeText(day) + '</span><span>' +
    escapeText(month) + '</span></time><span class="entry-copy"><span class="entry-title">' +
    title + '</span><span class="entry-meta">' + escapeText(article.categoryLabel) + ' · ' +
    escapeText(article.date.slice(0, 4)) + '</span>' +
    '<span class="entry-deck">' + escapeText(article.summary) + '</span></span>' +
    (article.cover ? '<img class="entry-thumb" src="' + escapeText(article.cover) + '" alt="">' : '') +
    '</button>' +
    (withRemove ? '<button type="button" class="icon-button save-button" data-save="' + id + '">' +
      icon("star") + '</button>' : '') + '</article>';
}

function updateSaveButtons() {
  document.querySelectorAll("[data-save]").forEach((button) => {
    const isSaved = bookmarks.has(button.dataset.save);
    button.setAttribute("aria-pressed", String(isSaved));
    button.setAttribute("aria-label", isSaved ? "取消收藏" : "收藏文章");
  });
}

function renderFeed() {
  const query = byId("search-input").value.trim().toLocaleLowerCase();
  const visible = articles.filter((item) => (category === "all" || item.category === category) &&
    [item.title, item.summary, item.field, item.label, item.categoryLabel, item.date].some((value) => value.toLocaleLowerCase().includes(query)));
  const papers = visible.filter((item) => item.source);
  const notes = visible.filter((item) => !item.source);
  byId("feed-entries").innerHTML = papers.map((item) => entry(item)).join("") +
    (notes.length ? '<div class="archive-label">编辑部笔记</div>' : '') +
    notes.map((item) => entry(item)).join("");
  const empty = byId("feed-empty");
  empty.hidden = visible.length !== 0;
  empty.textContent = query ? "没有找到对应的本地文章" : "本栏暂时没有本地文章";
}

function renderLibrary() {
  const saved = articles.filter((item) => bookmarks.has(item.id));
  byId("library-count").textContent = saved.length + " 篇";
  byId("library-entries").innerHTML = saved.map((item) => entry(item, true)).join("");
  byId("library-empty").hidden = saved.length !== 0;
}

function toggleBookmark(id) {
  if (!articleById.has(id)) return;
  const focused = document.activeElement;
  const next = new Set(bookmarks);
  const saving = !next.has(id);
  if (saving) next.add(id);
  else next.delete(id);

  try {
    localStorage.setItem(storageKey, JSON.stringify([...next]));
  } catch {
    notify("保存失败，请重试");
    return;
  }

  bookmarks = next;
  renderLibrary();
  updateSaveButtons();
  if (!saving && tab === "library" && !reading && !focused?.isConnected) {
    const target = byId("library-empty").querySelector("button");
    (byId("library-empty").hidden ? byId("library-title") : target).focus({ preventScroll: true });
  }
  notify(saving ? "已收藏" : "已取消收藏");
}

function notify(message) {
  const feedback = byId("feedback");
  clearTimeout(toastTimer);
  feedback.textContent = message;
  toastTimer = setTimeout(() => { feedback.textContent = ""; }, 1750);
}

function showTab(name, focus = true) {
  if (!panels.includes(name)) return;
  document.title = (name === "feed" ? "科研头条" : byId(name + "-title").textContent) + " · Hwei’s Signals";
  tab = name;
  reading = null;
  byId("reader").hidden = true;
  byId("tabs").hidden = false;
  for (const panel of panels) byId(panel).hidden = panel !== tab;
  byId("tabs").querySelectorAll("[data-tab]").forEach((button) => {
    if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (focus) byId(tab + "-title").focus({ preventScroll: true });
}

function pickCategory(name) {
  category = name;
  document.querySelectorAll("[data-category]").forEach((item) =>
    item.setAttribute("aria-pressed", String(item.dataset.category === category)));
  renderFeed();
}

function openSearch() {
  if (tab !== "feed") {
    pickCategory("all");
    navigate(routes.feed, { focus: false });
  }
  byId("search-row").hidden = false;
  byId("search-open").setAttribute("aria-expanded", "true");
  byId("search-input").focus();
}

function closeSearch() {
  byId("search-row").hidden = true;
  byId("search-input").value = "";
  byId("search-open").setAttribute("aria-expanded", "false");
  byId("search-open").focus();
  renderFeed();
}

function openReader(id, opener) {
  const article = articleById.get(id);
  if (!article) return;
  previousScroll = window.scrollY;
  previousOpener = opener;
  previousTab = tab;
  reading = id;
  byId(tab).hidden = true;
  byId("tabs").hidden = true;
  byId("reader").hidden = false;
  byId("reader-save").dataset.save = id;
  byId("reader-label").textContent = article.title;
  document.title = article.title + " · 科研头条";
  const paper = byId("reader-paper"), download = byId("reader-download");
  paper.textContent = article.source ? "阅读论文原文" : "阅读编辑手册";
  paper.href = article.source || "guide.html";
  download.hidden = !article.markdown;
  if (article.markdown) download.href = article.markdown;
  byId("story").innerHTML = '<h1 id="story-title" tabindex="-1">' + escapeText(article.title) +
    '</h1><div class="story-meta"><time datetime="' + escapeText(article.date) + '">' +
    escapeText(article.date) + '</time><span>' + escapeText(article.categoryLabel) +
    '</span><span>' + escapeText(article.label) + '</span></div>' +
    (article.cover ? '<figure><img class="cover" src="' + escapeText(article.cover) +
    '" alt="' + escapeText(article.coverAlt) + '"><figcaption>' +
    escapeText(article.caption) + '</figcaption></figure>' : '') +
    '<p class="summary">' + escapeText(article.summary) + '</p>' +
    (article.bodyHtml ? '<div class="prose">' + article.bodyHtml + '</div>' :
      article.sections.map(([heading, paragraph]) => '<section><h2>' + escapeText(heading) +
      '</h2><p>' + escapeText(paragraph) + '</p></section>').join("") +
      '<p class="takeaway">' + escapeText(article.takeaway) + '</p>');
  updateSaveButtons();
  window.scrollTo(0, 0);
  byId("story-title").focus({ preventScroll: true });
}

function syncRoute({ focus = true, opener = null } = {}) {
  if (displayedHash === location.hash) return;
  displayedHash = location.hash;
  const article = articleByRoute.get(displayedHash);
  if (article) {
    const from = history.state?.researchFrom;
    if (!opener) tab = panels.includes(from) ? from : "feed";
    openReader(article.id, opener);
    if (!opener) previousScroll = 0;
    return;
  }
  const panel = panelByRoute.get(displayedHash) ?? "feed";
  const restore = Boolean(reading) && panel === previousTab;
  showTab(panel, focus && !restore);
  window.scrollTo(0, restore ? previousScroll : 0);
  if (restore) (previousOpener?.isConnected ? previousOpener : byId(panel + "-title")).focus({ preventScroll: true });
}

function navigate(hash, { focus = true, opener = null } = {}) {
  if (location.hash === hash) {
    window.scrollTo(0, 0);
    return;
  }
  history.pushState(opener ? { researchFrom: tab } : null, "",
    hash || location.pathname + location.search);
  syncRoute({ focus, opener });
}

window.addEventListener("popstate", () => syncRoute());
window.addEventListener("hashchange", () => syncRoute());
byId("reader-back").addEventListener("click", () => {
  if (panels.includes(history.state?.researchFrom)) history.back();
  else navigate(routes.feed);
});
byId("search-open").addEventListener("click", () => byId("search-row").hidden ? openSearch() : closeSearch());
byId("search-close").addEventListener("click", closeSearch);
byId("search-input").addEventListener("input", renderFeed);
byId("search-input").addEventListener("keydown", (event) => { if (event.key === "Escape") closeSearch(); });

document.addEventListener("click", (event) => {
  const button = event.target.closest?.("button");
  if (!button) return;
  if (button.dataset.tab) {
    navigate(routes[button.dataset.tab], { focus: !byId("tabs").contains(button) });
  } else if (button.dataset.category) {
    pickCategory(button.dataset.category);
  } else if (button.hasAttribute("data-search")) openSearch();
  else if (button.hasAttribute("data-about")) byId("about").showModal();
  else if (button.dataset.open && articleById.has(button.dataset.open)) {
    navigate("#/article/" + encodeURIComponent(button.dataset.open), { opener: button });
  }
  else if (button.dataset.save) toggleBookmark(button.dataset.save);
});

byId("reader-share").addEventListener("click", async () => {
  if (!reading) return;
  try {
    if (navigator.share) await navigator.share({ title: articleById.get(reading).title, url: location.href });
    else { await navigator.clipboard.writeText(location.href); notify("已复制文章链接"); }
  } catch (error) { if (error.name !== "AbortError") notify("可复制地址栏中的文章链接"); }
});

const banner = byId("home-article");
const firstArticle = articles[0];
banner.hidden = !firstArticle;
if (firstArticle) {
  banner.dataset.open = firstArticle.id;
  byId("home-article-title").replaceChildren(...(firstArticle.bannerTitle ?? [firstArticle.title]).map((line) => {
    const span = document.createElement("span");
    span.textContent = line;
    return span;
  }));
  byId("home-article-cover").hidden = !firstArticle.cover;
  if (firstArticle.cover) byId("home-article-cover").src = firstArticle.cover;
  byId("home-entries").innerHTML = entry(firstArticle);
}
renderFeed();
renderLibrary();
updateSaveButtons();

syncRoute({ focus: false });

if (window.isSecureContext && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Search, reading and bookmarks continue to work without an offline cache.
    });
  }, { once: true });
}
