"use strict";
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const paths = {
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  enter: '<path d="M18 5v9H5m5-5-5 5 5 5"/>',
  history: '<path d="M3 9a9 9 0 1 1 0 6M3 3v6h6m3-3v6l4 2"/>',
  network:
    '<path d="m5 16 6-11 8 7-14 4 9 4 5-8"/><g fill="currentColor"><circle cx="5" cy="16" r="2"/><circle cx="11" cy="5" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="14" cy="20" r="1.5"/></g>',
  prior: '<path d="M12 20v-7m0 0L5 7m7 6 7-6M5 11V6h5m4 0h5v5"/>',
  next: '<path d="M12 4v7m0 0-7 6m7-6 7 6M5 13v5h5m4 0h5v-5"/>',
  back: '<path d="m10 5-7 7 7 7M3 12h18"/>',
  filter:
    '<path d="M3 7h18M3 17h18"/><path d="M8 4v6m8 4v6" stroke-width="3"/>',
  export: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  book: '<path d="M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3zM12 6v14"/>',
  code: '<path d="m7 6-5 6 5 6m10-12 5 6-5 6m-4-15-2 18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  panel:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  external: '<path d="M14 3h7v7m-1-6-9 9M10 5H4v15h15v-6"/>',
};
const icon = (name) =>
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' +
  paths[name] +
  "</svg>";
$$("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString("zh-CN") : "—");
const gstate = {
  graph: null,
  selected: null,
  focus: null,
  tab: "similar",
  view: "map",
  lo: null,
  hi: null,
  stack: [],
};
let ongoing = null,
  graphAPI = null,
  previousGraphKey = "",
  resizeTimer = 0;
const titleOf = (p) =>
  !p || p.metadata_missing || !p.title ? "题名未收录" : p.title;
const yearOf = (p) => (Number(p?.year) > 0 ? Number(p.year) : null);
const shortName = (p) =>
  p?.authors?.length
    ? p.authors[0] + (p.authors.length > 1 ? " 等" : "")
    : "作者未收录";
const meta = (p) =>
  [shortName(p), yearOf(p), p?.venue].filter(Boolean).join(" · ");
const record = (id) =>
  gstate.graph?.papers?.[id] ||
  gstate.graph?.nodes.find((n) => n.id === id) || {
    id,
    metadata_missing: true,
  };
const score = (s) => (Number.isFinite(s) ? (s * 100).toFixed(1) + "%" : "—");
const inYear = (p) =>
  !(gstate.lo || gstate.hi) ||
  ((yearOf(p) || 0) >= (gstate.lo ?? 1) &&
    (yearOf(p) || Infinity) <= (gstate.hi ?? 9999));
const incident = (id) =>
  gstate.graph.edges
    .filter((e) => e.source === id || e.target === id)
    .sort((a, b) => b.score - a.score);
const currentRows = () =>
  gstate.tab === "similar"
    ? gstate.graph.nodes.filter(inYear).map((p) => ({ id: p.id, p }))
    : gstate.graph[gstate.tab]
        .map((row) => ({ ...row, p: record(row.id) }))
        .filter((row) => inYear(row.p));
const paperUrl = (p) => {
  const doi = String(p?.doi || "").replace(
    /^https?:\/\/(?:dx\.)?doi\.org\//i,
    "",
  );
  if (/^10\.\d{4,9}\/[^\s]+$/i.test(doi))
    return (
      "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/")
    );
  const id = String(p?.id || "").replace(/^https?:\/\/openalex.org\//, "");
  return /^W\d+$/.test(id) ? "https://openalex.org/" + id : null;
};
function feed(msg = "", error = false) {
  const el = $("#feedback");
  el.hidden = !msg;
  el.classList.toggle("error", error);
  el.innerHTML = msg
    ? "<span>" +
      esc(msg) +
      '</span><button type="button" aria-label="关闭提示">×</button>'
    : "";
  if (msg) el.lastElementChild.onclick = () => feed();
}
function closeMenus(except = "") {
  for (const [menu, btn] of [
    ["#results", ""],
    ["#history-pop", "#history-btn"],
    ["#year-pop", "#year-menu"],
    ["#export-pop", "#export-menu"],
  ])
    if (menu !== except) {
      $(menu).hidden = true;
      if (btn) $(btn).setAttribute("aria-expanded", "false");
    }
}
function openMenu(menu, btn) {
  const open = $(menu).hidden;
  closeMenus(open ? menu : "");
  $(menu).hidden = !open;
  if (btn) $(btn).setAttribute("aria-expanded", String(open));
  return open;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".tool-group,.search-wrap,.history-wrap")) closeMenus();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeMenus();
    $("#search-input").blur();
  }
});
async function getJSON(path, signal) {
  if (document.documentElement.dataset.runtime === "pages") {
    if (!globalThis.PaperAtlasPages) throw Error("网页资源尚未加载完成，请刷新页面。");
    return globalThis.PaperAtlasPages.request(path, signal);
  }
  let res;
  try {
    res = await fetch(path, { signal });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw Error("未能连接本地服务。请确认 Paper Atlas 已启动，再试一次。");
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw Error("本地服务没有返回有效数据，请重试。");
  }
  if (!res.ok) {
    const n = Number(data.retry_after);
    throw Error(
      (data.error || "无法完成请求。") +
        (n > 0 ? " 可在 " + Math.ceil(n) + " 秒后重试。" : ""),
    );
  }
  return data;
}
function startRequest() {
  ongoing?.abort();
  ongoing = new AbortController();
  document.body.classList.add("loading");
  return ongoing;
}
function finishRequest(c) {
  if (ongoing === c) {
    ongoing = null;
    document.body.classList.remove("loading");
  }
}
function snapshot() {
  return Object.fromEntries(
    ["graph", "selected", "focus", "tab", "view", "lo", "hi"].map((k) => [
      k,
      gstate[k],
    ]),
  );
}
async function loadGraph(params = null, selectedId = null) {
  const c = startRequest();
  closeMenus();
  feed(
    params
      ? "正在读取图谱；首次采集引文可能需要一些时间。"
      : "正在读取本地示例…",
  );
  try {
    const gr = await getJSON(
      params ? "/api/graph?" + new URLSearchParams(params) : "/api/example",
      c.signal,
    );
    if (c.signal.aborted) return;
    if (!gr.nodes?.length || !gr.papers || !gr.seed)
      throw Error("图谱缺少中心论文。");
    if (gstate.graph && gstate.graph.seed !== gr.seed)
      gstate.stack.push(snapshot());
    Object.assign(gstate, {
      graph: gr,
      selected: gr.papers[selectedId] ? selectedId : gr.seed,
      focus: null,
      tab: "similar",
      view: "map",
      lo: null,
      hi: null,
    });
    feed(
      gr.nodes.length === 1
        ? "该样本没有可核实的相似论文。已保留中心论文和现有引文信息。"
        : "",
    );
    renderAll();
    $("#papers").scrollTop = 0;
  } catch (e) {
    if (e.name !== "AbortError") feed(e.message, true);
  } finally {
    finishRequest(c);
  }
}
function restore() {
  if (!gstate.stack.length) return;
  ongoing?.abort();
  closeMenus();
  feed();
  Object.assign(gstate, gstate.stack.pop());
  renderAll();
}
function recenter(id) {
  if (!id || id === gstate.graph.seed) return;
  loadGraph({
    id,
    ...(gstate.graph.coverage?.mode === "example" &&
    gstate.graph.nodes.some((p) => p.id === id)
      ? { from_example: "1" }
      : {}),
  });
}
function candidates(list, action) {
  return list
    .map(
      (p, i) =>
        '<button class="popup-item" data-' +
        action +
        '="' +
        esc(p.id) +
        '"><b>' +
        esc(titleOf(p)) +
        "</b><small>" +
        esc(meta(p)) +
        "</small></button>",
    )
    .join("");
}
$("#search-form").onsubmit = async (e) => {
  e.preventDefault();
  const query = $("#search-input").value.trim();
  if (!query) {
    $("#search-input").focus();
    return;
  }
  const doi = query
    .replace(/^doi:\s*/i, "")
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  if (/^10\.\d{4,9}\/\S+$/i.test(doi)) {
    loadGraph({ doi });
    return;
  }
  const c = startRequest(),
    box = $("#results");
  closeMenus();
  feed();
  box.hidden = false;
  box.innerHTML =
    '<div class="popup-heading" role="status">正在检索标题…</div>';
  try {
    const d = await getJSON(
      "/api/search?" + new URLSearchParams({ q: query }),
      c.signal,
    );
    if (c.signal.aborted) return;
    box.innerHTML =
      (d.notice
        ? '<div class="quiet-note popup-heading">' + esc(d.notice) + "</div>"
        : "") +
      (d.results?.length
        ? '<div class="popup-heading">选择论文 · ' +
          d.results.length +
          " 项</div>" +
          candidates(d.results, "result")
        : '<div class="empty"><b>没有匹配的论文</b>试试完整英文标题或 DOI。</div>');
  } catch (er) {
    if (er.name !== "AbortError") {
      box.hidden = true;
      feed(er.message, true);
    }
  } finally {
    finishRequest(c);
  }
};
$("#results").onclick = (e) => {
  const btn = e.target.closest("[data-result]");
  if (btn) loadGraph({ id: btn.dataset.result });
};
$("#history-btn").onclick = async () => {
  if (!openMenu("#history-pop", "#history-btn")) return;
  let box = $("#history-pop");
  box.innerHTML = '<div class="popup-heading">正在读取历史…</div>';
  try {
    const d = await getJSON("/api/history");
    box.innerHTML =
      '<div class="popup-heading">本机保存的图谱</div>' +
      (d.results?.length
        ? candidates(d.results, "history")
        : '<div class="empty">打开过的图谱会出现在这里。</div>');
  } catch (er) {
    box.innerHTML = '<div class="empty">' + esc(er.message) + "</div>";
  }
};
$("#history-pop").onclick = (e) => {
  const btn = e.target.closest("[data-history]");
  if (btn) loadGraph({ id: btn.dataset.history, history: "1" });
};
$("#back").onclick = restore;
function setView(tab, view) {
  closeMenus();
  gstate.tab = tab;
  if (view) gstate.view = view;
  gstate.focus = null;
  renderViews();
  renderInspector();
}
$$("[data-tab]").forEach((b) => (b.onclick = () => setView(b.dataset.tab)));
$("#view-map").onclick = () => setView("similar", "map");
$("#view-list").onclick = () => setView("similar", "list");
// Footer shortcuts reuse the existing controls, without reloading the current graph.
$(".footer-nav").addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = document.querySelector(link.hash);
  if (!target) return;
  event.preventDefault();
  if (target.dataset.tab && gstate.graph) {
    setView(target.dataset.tab, target.dataset.tab === "similar" ? "map" : undefined);
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center" });
});
function focusInspector() {
  if (window.innerWidth <= 620)
    $("#right").scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
}
function selectPaper(id, scroll = false) {
  gstate.selected = id;
  syncAddress();
  gstate.focus = null;
  renderPapers();
  renderInspector();
  graphAPI?.mark();
  if (scroll) focusInspector();
}
function chooseEdge(edge, scroll = true) {
  gstate.focus = { type: "edge", edge };
  renderInspector();
  graphAPI?.mark();
  if (scroll) focusInspector();
}
function chooseGroup(row, kind) {
  gstate.focus = { type: "group", id: row.id, kind, members: row.members };
  renderInspector();
  graphAPI?.mark();
  focusInspector();
}
function syncAddress() {
  if (!gstate.graph) return;
  const u = new URL(location.href);
  u.searchParams.set("graph", gstate.graph.seed);
  if (gstate.graph.coverage?.mode === "example" && gstate.graph.coverage?.neighborhood_seed !== gstate.graph.seed)
    u.searchParams.set("sample", "1");
  else u.searchParams.delete("sample");
  if (gstate.selected && gstate.selected !== gstate.graph.seed)
    u.searchParams.set("paper", gstate.selected);
  else u.searchParams.delete("paper");
  history.replaceState(null, "", u);
}
function renderAll() {
  syncAddress();
  const g = gstate.graph,
    p = record(g.seed),
    ys = g.nodes.map(yearOf).filter(Boolean);
  $("#seed-title").textContent = titleOf(p);
  document.title = titleOf(p) + " · Paper Atlas";
  $("#seed-info").innerHTML =
    '<span class="tag rust">中心论文</span>' + esc(meta(p));
  $("#stats").innerHTML = [
    [g.nodes.length - 1, "相似论文"],
    [g.edges.length, "有证据的关系"],
    [ys.length ? Math.min(...ys) + "–" + Math.max(...ys) : "—", "发表年份"],
  ]
    .map(
      ([a, b]) =>
        '<div class="stat"><strong>' +
        esc(a) +
        "</strong><small>" +
        b +
        "</small></div>",
    )
    .join("");
  $("#back").hidden = !gstate.stack.length;
  $("#source-text").textContent =
    "OpenAlex  /  " +
    (g.coverage?.mode === "example" ? "内置离线样本" : "本地保存的采样图谱");
  $("#scope-text").textContent = [
    g.coverage?.note,
    document.documentElement.dataset.runtime === "pages" ? "联网检索直接访问 OpenAlex，历史图谱保存在当前浏览器。" : "",
    g.coverage?.sample_size
      ? "采样记录 " + g.coverage.sample_size + " 篇。"
      : "",
    "相似度取共享参考文献、共同施引论文两项 Jaccard 相似度的平均，仅计入有观测数据的分项。排名只针对本次采样；未匹配的引文不等于不存在。",
  ]
    .filter(Boolean)
    .join(" ");
  if (g.seed === "W2108680868") {
    const ref = document.createElement("a");
    ref.href = "./reference/cobo.svg";
    ref.target = "_blank";
    ref.rel = "noreferrer";
    ref.textContent = "原站实测对照 ↗";
    ref.className = "source-compare";
    $("#scope-text").append(" ", ref);
  }
  $("#year-menu").classList.toggle("on", !!(gstate.lo || gstate.hi));
  $("#year-menu span").textContent =
    gstate.lo || gstate.hi
      ? (gstate.lo || "不限") + "–" + (gstate.hi || "不限")
      : "年份";
  fitWorkspace();
  renderPapers();
  renderViews();
  renderInspector();
}
function renderPapers() {
  const g = gstate.graph,
    rows = g.nodes.filter(inYear);
  $("#paper-total").textContent = rows.length;
  $("#papers").innerHTML =
    rows
      .map(
        (p) =>
          '<button class="paper-row ' +
          (gstate.selected === p.id ? "sel" : "") +
          '" data-id="' +
          esc(p.id) +
          '" aria-pressed="' +
          (gstate.selected === p.id) +
          '"><span class="row-info">' +
          (p.id === g.seed ? '<span class="tag rust">中心</span>' : "") +
          esc([yearOf(p), shortName(p)].filter(Boolean).join(" · ")) +
          '</span><span class="row-title">' +
          esc(titleOf(p)) +
          "</span></button>",
      )
      .join("") || '<div class="empty">该年份范围内没有图内论文。</div>';
}
$("#papers").onclick = (e) => {
  const btn = e.target.closest("[data-id]");
  if (btn) selectPaper(btn.dataset.id, true);
};
function renderViews() {
  if (!gstate.graph) return;
  const sim = gstate.tab === "similar",
    map = sim && gstate.view === "map";
  $$("[data-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === gstate.tab);
    b.setAttribute("aria-pressed", String(b.dataset.tab === gstate.tab));
  });
  $("#views").hidden = !sim;
  $("#view-map").classList.toggle("active", map);
  $("#view-map").setAttribute("aria-pressed", String(map));
  $("#view-list").classList.toggle("active", !map);
  $("#view-list").setAttribute("aria-pressed", String(!map));
  $("#atlas-graph").hidden = !map;
  $("#map-foot").hidden = !map;
  $("#map-list").hidden = map;
  $("#middle-label").textContent = map
    ? "关系网络"
    : { similar: "相似论文", prior: "基础文献", derivative: "后续研究" }[
        gstate.tab
      ];
  if (map) {
    renderGraph();
    return;
  }
  const rows = currentRows(),
    group = !sim;
  $("#map-list").innerHTML =
    '<p class="section-blurb">' +
    (sim
      ? "按中心论文的相似度排列。"
      : gstate.tab === "prior"
        ? "图内论文共同引用了哪些文献？按引用它的图内论文数排序。"
        : "哪些研究同时引用了图内论文？按它引用的图内论文数排序。") +
    " 当前显示 " +
    rows.length +
    " 篇。</p>" +
    rows
      .map(
        (r, i) =>
          '<div class="table-row"><span class="list-rank">' +
          String(i + 1).padStart(2, "0") +
          '</span><button class="table-info" data-doc="' +
          esc(r.id) +
          '"><span class="row-title">' +
          esc(titleOf(r.p)) +
          '</span><span class="row-info">' +
          esc(meta(r.p)) +
          "</span></button>" +
          (group
            ? '<button class="member-count" data-group="' +
              esc(r.id) +
              '" title="查看对应的图内论文">' +
              r.members.length +
              " 篇 ↗</button>"
            : r.id === gstate.graph.seed
              ? '<span class="tag rust">中心</span>'
              : '<span class="badge">' + score(r.p.score) + "</span>") +
          "</div>",
      )
      .join("") +
    (rows.length
      ? ""
      : '<div class="empty">当前样本或年份范围没有匹配的文献。</div>');
  $("#map-list").scrollTop = 0;
}
$("#map-list").onclick = (e) => {
  let b = e.target.closest("[data-group]");
  if (b) {
    chooseGroup(
      gstate.graph[gstate.tab].find((r) => r.id === b.dataset.group),
      gstate.tab,
    );
    return;
  }
  b = e.target.closest("[data-doc]");
  if (b) selectPaper(b.dataset.doc, true);
};
function refRow(id) {
  const p = record(id),
    url = paperUrl(p);
  return (
    '<div class="ref-item">' +
    (gstate.graph.nodes.some((n) => n.id === id)
      ? '<button data-pick="' + esc(id) + '">' + esc(titleOf(p)) + "</button>"
      : url
        ? '<a class="ref-title" target="_blank" rel="noreferrer" href="' +
          esc(url) +
          '">' +
          esc(titleOf(p)) +
          " ↗</a>"
        : "<span>" + esc(titleOf(p)) + "</span>") +
    "<small>" +
    esc(p.metadata_missing ? p.id : meta(p)) +
    "</small></div>"
  );
}
// Records with an explicit null were checked; a missing field in an older cached graph was not.
const abstractCache = new Map();
let abstractTicket = 0,
  abstractRequest = null;
function renderAbstract(box, p, ticket) {
  const update = (text, state) => {
    if (ticket !== abstractTicket || !box.isConnected) return;
    box.innerHTML = '<h4 class="subhead">原文摘要</h4>';
    if (!text) {
      const note = document.createElement("div");
      note.className = "quiet-note";
      note.textContent = state;
      box.append(note);
      return;
    }
    const body = document.createElement("p");
    body.className = "abstract-text truncated";
    body.textContent = text;
    box.append(body);
    if (body.scrollHeight > body.clientHeight + 2) {
      const toggle = document.createElement("button");
      toggle.className = "abstract-toggle";
      toggle.textContent = "展开摘要";
      toggle.setAttribute("aria-expanded", "false");
      toggle.onclick = () => {
        const limited = body.classList.toggle("truncated");
        toggle.textContent = limited ? "展开摘要" : "收起摘要";
        toggle.setAttribute("aria-expanded", String(!limited));
      };
      box.append(toggle);
    }
  };
  if (Object.hasOwn(p, "abstract") || abstractCache.has(p.id)) {
    update(
      Object.hasOwn(p, "abstract") ? p.abstract : abstractCache.get(p.id),
      "OpenAlex 未收录这篇论文的摘要。",
    );
    return;
  }
  update(null, "正在读取原文摘要…");
  const request = new AbortController();
  abstractRequest = request;
  getJSON("/api/abstract?" + new URLSearchParams({ id: p.id }), request.signal)
    .then((data) => {
      if (data.id !== p.id || !Object.hasOwn(data, "abstract"))
        throw Error("摘要响应无效。");
      abstractCache.set(p.id, data.abstract);
      update(data.abstract, "OpenAlex 未收录这篇论文的摘要。");
    })
    .catch((e) => {
      if (e.name === "AbortError") return;
      update(null, "暂时无法读取摘要：" + e.message);
      if (ticket === abstractTicket && box.isConnected) {
        const retry = document.createElement("button");
        retry.className = "abstract-toggle";
        retry.textContent = "重试";
        retry.onclick = () => renderAbstract(box, p, ticket);
        box.append(retry);
      }
    })
    .finally(() => {
      if (abstractRequest === request) abstractRequest = null;
    });
}
function renderInspector() {
  const ticket = ++abstractTicket;
  abstractRequest?.abort();
  abstractRequest = null;
  const { graph: g, focus: f } = gstate;
  if (!g) return;
  const el = $("#inspector");
  el.scrollTop = 0;
  if (f?.type === "edge") {
    const e = f.edge;
    $("#detail-heading").textContent = "连线证据";
    el.innerHTML =
      '<span class="tag neutral">相似度 ' +
      score(e.score) +
      '</span><h3 class="edge-title">' +
      esc(titleOf(record(e.source))) +
      '</h3><div class="quiet-note">与</div><h3 class="edge-title">' +
      esc(titleOf(record(e.target))) +
      "</h3>" +
      [
        ["共同引用的文献", e.shared_refs],
        ["同时引用两篇的论文", e.shared_citers],
      ]
        .map(
          ([t, ids]) =>
            '<h4 class="subhead">' +
            t +
            " <small>" +
            ids.length +
            " 篇</small></h4>" +
            (ids.length
              ? ids.map(refRow).join("")
              : '<div class="quiet-note">本次采样未观察到。</div>'),
        )
        .join("");
    return;
  }
  if (f?.type === "group") {
    $("#detail-heading").textContent = "引文证据";
    el.innerHTML =
      '<span class="tag">' +
      (f.kind === "prior" ? "基础文献" : "后续研究") +
      '</span><h3 class="detail-title">' +
      esc(titleOf(record(f.id))) +
      '</h3><div class="quiet-note">' +
      esc(meta(record(f.id))) +
      '</div><h4 class="subhead">' +
      (f.kind === "prior" ? "引用它的图内论文" : "它引用的图内论文") +
      " <small>" +
      f.members.length +
      " 篇</small></h4>" +
      f.members.map(refRow).join("");
    return;
  }
  if (!gstate.selected) {
    $("#detail-heading").textContent = "论文详情";
    el.innerHTML = '<div class="quiet-note">选择一篇论文以查看详情。</div>';
    return;
  }
  const p = record(gstate.selected),
    seed = p.id === g.seed,
    url = paperUrl(p),
    adj = incident(p.id);
  $("#detail-heading").textContent = "论文详情";
  el.innerHTML =
    '<span class="tag ' +
    (seed ? "rust" : "neutral") +
    '">' +
    (seed
      ? "中心论文"
      : g.nodes.some((n) => n.id === p.id)
        ? "图内论文"
        : "引文记录") +
    '</span><h3 class="detail-title">' +
    esc(titleOf(p)) +
    '</h3><div class="authors">' +
    esc(p.authors?.length ? p.authors.join(" · ") : "作者未收录") +
    '</div><p class="detail-facts">' +
    esc(
      [
        yearOf(p) || "年份未收录",
        p.venue || "来源未收录",
        "被引 " + fmt(p.cited_by_count) + " 次",
      ].join(" · "),
    ) +
    '</p><div class="actions">' +
    (!seed && !p.metadata_missing
      ? '<button id="recenter" class="action primary">' +
        icon("network") +
        "以此论文建图</button>"
      : "") +
    (url
      ? '<a class="action" href="' +
        esc(url) +
        '" target="_blank" rel="noreferrer">' +
        icon("external") +
        (String(url).includes("doi.org") ? "打开 DOI" : "打开 OpenAlex") +
        "</a>"
      : "") +
    "</div>" +
    '<section class="paper-abstract"></section>' +
    (adj.length
      ? '<h4 class="subhead">关联证据 <small>' +
        adj.length +
        " 条连线</small></h4>" +
        adj
          .map((e) => {
            const other = e.source === p.id ? e.target : e.source;
            return (
              '<div class="ref-item"><button data-other="' +
              esc(other) +
              '">' +
              esc(titleOf(record(other))) +
              "</button><small>共同参考 " +
              e.shared_refs.length +
              " · 共同施引 " +
              e.shared_citers.length +
              "</small></div>"
            );
          })
          .join("")
      : "");
  renderAbstract(el.querySelector(".paper-abstract"), p, ticket);
}
$("#inspector").onclick = (e) => {
  let b = e.target.closest("#recenter");
  if (b) {
    recenter(gstate.selected);
    return;
  }
  b = e.target.closest("[data-pick]");
  if (b) {
    selectPaper(b.dataset.pick);
    return;
  }
  b = e.target.closest("[data-other]");
  if (b) {
    const a = gstate.selected,
      z = b.dataset.other,
      edge = gstate.graph.edges.find(
        (x) =>
          (x.source === a && x.target === z) ||
          (x.target === a && x.source === z),
      );
    if (edge) chooseEdge(edge, false);
  }
};
function renderGraph() {
  const host = $("#atlas-graph"),
    g = gstate.graph,
    w = host.clientWidth,
    h = host.clientHeight;
  if (!w || !h) return;
  const key = [g.seed, gstate.lo, gstate.hi, w, h].join(":");
  if (graphAPI?.graph === g && key === previousGraphKey) {
    graphAPI.mark();
    return;
  }
  previousGraphKey = key;
  host.replaceChildren();
  graphAPI = null;
  const papers = g.nodes.filter(inYear),
    years = g.nodes.map(yearOf).filter(Boolean);
  if (!papers.length) {
    host.innerHTML = '<div class="graph-empty">该年份范围没有图内论文。</div>';
    $("#legend").replaceChildren();
    return;
  }
  const view = PaperNetwork.draw({
    host,
    nodes: papers,
    edges: g.edges,
    seed: g.seed,
    years,
    titleOf,
    yearOf,
    fmt,
    onPaper: (id) => selectPaper(id, true),
    onEdge: (e) => chooseEdge(e),
  });
  graphAPI = {
    graph: g,
    fit: view.fit,
    scale: view.scale,
    hover: view.hover,
    mark: () =>
      view.mark(
        gstate.selected,
        gstate.focus?.type === "edge" ? gstate.focus.edge : null,
      ),
  };
  graphAPI.mark();
  $("#legend").innerHTML =
    '<div class="legend-line">年份 ' +
    (years.length ? Math.min(...years) : "—") +
    ' <span class="scale"></span> ' +
    (years.length ? Math.max(...years) : "—") +
    "</div><div>圆大小：被引次数 · 显示 " +
    view.count +
    " 条相似连线</div>";
}
$("#zoom-in").onclick = () => graphAPI?.scale(1.25);
$("#zoom-out").onclick = () => graphAPI?.scale(0.8);
$("#fit").onclick = () => graphAPI?.fit();
const fitWorkspace = () =>
  document.documentElement.style.setProperty(
    "--worktop",
    Math.round($(".columns").getBoundingClientRect().top + window.scrollY) +
      "px",
  );
const workSizer = new ResizeObserver(fitWorkspace);
for (const selector of [".mast", ".hero", ".tabs", "#feedback"])
  workSizer.observe($(selector));
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (gstate.graph && !$("#atlas-graph").hidden) renderGraph();
  }, 75);
}).observe($("#middle"));
$("#year-menu").onclick = () => {
  if (!gstate.graph || !openMenu("#year-pop", "#year-menu")) return;
  const ys = [
    ...new Set(Object.values(gstate.graph.papers).map(yearOf).filter(Boolean)),
  ].sort((a, b) => a - b);
  const control = (id, t, v) =>
    "<label>" +
    t +
    '<select id="' +
    id +
    '"><option value="">不限</option>' +
    ys
      .map(
        (y) =>
          '<option value="' +
          y +
          '" ' +
          (y === v ? "selected" : "") +
          ">" +
          y +
          "</option>",
      )
      .join("") +
    "</select></label>";
  $("#year-pop").innerHTML =
    '<div class="year-fields">' +
    control("year-from", "起始年份", gstate.lo) +
    control("year-to", "结束年份", gstate.hi) +
    '</div><button class="action" id="apply-years">应用筛选</button><button id="reset-years">清除筛选</button>';
  $("#apply-years").onclick = () => {
    const lo = Number($("#year-from").value) || null,
      hi = Number($("#year-to").value) || null;
    if (lo && hi && lo > hi) {
      feed("起始年份不能晚于结束年份。", true);
      return;
    }
    applyYears(lo, hi);
  };
  $("#reset-years").onclick = () => applyYears(null, null);
};
function applyYears(lo, hi) {
  gstate.lo = lo;
  gstate.hi = hi;
  closeMenus();
  feed();
  gstate.focus = null;
  if (!inYear(record(gstate.selected)))
    gstate.selected = gstate.graph.nodes.find(inYear)?.id || null;
  renderAll();
}
$("#export-menu").onclick = () => {
  if (gstate.graph) openMenu("#export-pop", "#export-menu");
};
function save(text, mime, name) {
  const u = URL.createObjectURL(new Blob([text], { type: mime })),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
  closeMenus();
}
// Citation export uses the active table and date filter; graph export uses unmodified server data.
const bibEsc = (v) =>
  String(v).replace(
    /[\\{}%&#_$~^]/g,
    (c) =>
      ({
        "\\": "\\textbackslash{}",
        "{": "\\{",
        "}": "\\}",
        "%": "\\%",
        "&": "\\&",
        "#": "\\#",
        _: "\\_",
        $: "\\$",
        "~": "\\textasciitilde{}",
        "^": "\\textasciicircum{}",
      })[c],
  );
$("#export-bib").onclick = () => {
  const rows = currentRows();
  if (!rows.length) {
    closeMenus();
    feed("当前列表为空，没有可导出的文献。", true);
    return;
  }
  const text =
    rows
      .map(({ p }) => {
        const fields = {
            title: p.metadata_missing ? null : titleOf(p),
            author: p.authors?.map(bibEsc).join(" and "),
            year: yearOf(p),
            journal: p.venue,
            doi: p.doi?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ""),
            url: paperUrl(p),
            note: p.metadata_missing ? "Metadata unavailable" : null,
          },
          id = String(p.id)
            .split("/")
            .pop()
            .replace(/[^a-z\d_-]/gi, "");
        return (
          "@" +
          (p.venue ? "article" : "misc") +
          "{" +
          id +
          ",\n" +
          Object.entries(fields)
            .filter(([, v]) => v != null && v !== "")
            .map(
              ([k, v]) =>
                "  " + k + " = {" + (k === "author" ? v : bibEsc(v)) + "}",
            )
            .join(",\n") +
          "\n}"
        );
      })
      .join("\n\n") + "\n";
  save(
    text,
    "application/x-bibtex;charset=utf-8",
    "paper-atlas-" + gstate.tab + ".bib",
  );
};
$("#export-json").onclick = () =>
  save(
    JSON.stringify(gstate.graph, null, 2) + "\n",
    "application/json",
    "paper-atlas-" + gstate.graph.seed + ".json",
  );
const initialParams = new URLSearchParams(location.search),
  initialGraph = initialParams.get("graph"),
  initialPaper = initialParams.get("paper"),
  validId = (id) => /^W[1-9]\d{0,18}$/.test(id || "");
loadGraph(
  validId(initialGraph) ? { id: initialGraph, ...(initialParams.get("sample") === "1" ? { from_example: "1" } : { history: "1" }) } : null,
  validId(initialPaper) ? initialPaper : null,
);

if (document.documentElement.dataset.runtime === "pages" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    // A browser that disables offline storage can still use the live page.
  });
}
