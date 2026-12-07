/* The Pages edition talks directly to OpenAlex. Its data never passes through
   the site's owner: searches, saved graphs and history stay in this browser. */
(() => {
  "use strict";
  const BASE = "https://api.openalex.org";
  const INDEX = "abstract_inverted_index";
  const META =
    "id,doi,display_name,publication_year,authorships,primary_location,cited_by_count";
  const DETAIL = META + "," + INDEX,
    FIELDS = DETAIL + ",referenced_works";
  const REF_LIMIT = 45,
    CITER_LIMIT = 40,
    HOP_LIMIT = 40,
    EVIDENCE_LIMIT = 240,
    BATCH = 40;
  const sampleURL = new URL("./data/example.json", document.baseURI);
  const demoSeed = "W2787217498",
    demoDoi = "10.1126/science.aar2711";
  const titleKey = (value) => value.trim().replace(/\s+/g, " ").toLowerCase();
  const validId = (value) => /^W[1-9]\d{0,18}$/.test(value || "");
  const workId = (url) =>
    String(url || "")
      .split("/")
      .pop();
  const summary = (p) =>
    Object.fromEntries(
      ["id", "title", "authors", "year", "venue", "doi", "cited_by_count"].map(
        (k) => [k, p[k]],
      ),
    );
  const engine = () => globalThis.PaperAtlasEngine;
  const aborted = (signal) => {
    if (signal?.aborted) throw new DOMException("已取消请求。", "AbortError");
  };
  function normalizeId(value) {
    const id = String(value || "")
      .trim()
      .toUpperCase();
    if (!validId(id)) throw Error("OpenAlex 编号格式不正确。");
    return id;
  }
  function normalizeDoi(value) {
    let doi = String(value || "")
      .trim()
      .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
    try {
      doi = decodeURIComponent(doi).toLowerCase();
    } catch {
      throw Error("DOI 编码有误。");
    }
    if (doi.length > 512 || !/^10\.\d{4,9}\/[^\s<>\u0000-\u001f]+$/.test(doi))
      throw Error("DOI 格式不正确，例如 10.1126/science.aar2711。");
    return doi;
  }
  function parseWork(raw, metadataOnly) {
    const id = workId(raw?.id);
    if (!validId(id)) throw Error("OpenAlex 返回了无法识别的论文编号。");
    const p = {
      id,
      title: raw.display_name || id,
      year: raw.publication_year ?? null,
      authors: (raw.authorships || [])
        .map((r) => r?.author?.display_name)
        .filter(Boolean),
      venue: raw.primary_location?.source?.display_name || "",
      doi: (raw.doi || "").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ""),
      cited_by_count: raw.cited_by_count ?? null,
    };
    if (!raw.display_name) p.metadata_missing = true;
    if (Object.hasOwn(raw, INDEX)) p[INDEX] = raw[INDEX];
    if (metadataOnly) p.metadata_only = true;
    else
      p.refs = [
        ...new Set(
          (raw.referenced_works || [])
            .map(workId)
            .filter((x) => validId(x) && x !== id),
        ),
      ];
    return p;
  }

  class SourceError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  async function openAlex(path, params, signal) {
    const url = new URL(path, BASE);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    for (let attempt = 0; attempt < 2; attempt++) {
      aborted(signal);
      const controller = new AbortController();
      const stop = () => controller.abort();
      signal?.addEventListener("abort", stop, { once: true });
      const timeout = setTimeout(stop, 22000);
      try {
        const r = await fetch(url, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
        });
        if (r.ok) return await r.json();
        if (r.status === 404)
          throw new SourceError("OpenAlex 未收录这篇论文。", 404);
        if (r.status === 429) {
          const info = await r.json().catch(() => ({}));
          const header = r.headers.get("Retry-After");
          let wait = null;
          if (header)
            wait = /^\d+$/.test(header)
              ? Number(header)
              : Math.ceil((Date.parse(header) - Date.now()) / 1000);
          const hint =
            Number.isFinite(wait) && wait > 0
              ? Math.ceil(wait) + " 秒后重试。"
              : info.reason === "daily_budget"
                ? "匿名日额度已用完，请在 UTC 0 点后重试。"
                : "请稍后重试。";
          throw new SourceError("OpenAlex 已限流。" + hint, 429);
        }
        if (r.status === 401 || r.status === 403)
          throw new SourceError(
            "OpenAlex 拒绝了匿名请求。可打开已有图谱，或稍后再试。",
            r.status,
          );
        if (attempt === 0 && [502, 503, 504].includes(r.status)) {
          await new Promise((resolve) => setTimeout(resolve, 700));
          continue;
        }
        throw new SourceError(
          "OpenAlex 暂时无法返回数据（HTTP " + r.status + "）。",
          r.status,
        );
      } catch (e) {
        aborted(signal);
        if (e instanceof SourceError) throw e;
        throw new SourceError(
          controller.signal.aborted
            ? "读取 OpenAlex 超时，请稍后重试。"
            : "无法从 OpenAlex 读取数据，请检查网络后重试。",
          503,
        );
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", stop);
      }
    }
  }
  async function list(params, metaOnly, signal) {
    const data = await openAlex("/works", params, signal);
    if (!Array.isArray(data?.results))
      throw new SourceError("OpenAlex 没有返回有效的文献列表。", 502);
    return data.results.map((r) => parseWork(r, metaOnly));
  }
  async function byIds(ids, metaOnly, signal) {
    const found = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const part = ids.slice(i, i + BATCH);
      found.push(
        ...(await list(
          {
            filter: "openalex:" + part.join("|"),
            select: metaOnly ? DETAIL : FIELDS,
            per_page: part.length,
          },
          metaOnly,
          signal,
        )),
      );
    }
    return found;
  }
  const citing = (ids, limit, order, signal) =>
    list(
      {
        filter: "cites:" + ids.join("|"),
        sort: order,
        select: FIELDS,
        per_page: limit,
      },
      false,
      signal,
    );
  async function collect(seed, signal) {
    const works = Object.create(null);
    works[seed.id] = seed;
    const add = (rows) =>
      rows.forEach((p) => {
        works[p.id] = p;
      });
    const sorted = [...seed.refs].sort();
    const refs =
      sorted.length <= REF_LIMIT
        ? sorted
        : Array.from(
            { length: REF_LIMIT },
            (_, i) =>
              sorted[Math.floor((i * (sorted.length - 1)) / (REF_LIMIT - 1))],
          );
    add(await byIds(refs, false, signal));
    const citers = [
      ...(await citing(
        [seed.id],
        CITER_LIMIT / 2,
        "cited_by_count:desc",
        signal,
      )),
      ...(await citing(
        [seed.id],
        CITER_LIMIT / 2,
        "publication_date:desc",
        signal,
      )),
    ];
    add(citers);
    const freq = new Map();
    for (const p of new Map(citers.map((c) => [c.id, c])).values())
      if (p.refs.includes(seed.id))
        for (const id of p.refs)
          if (!works[id]) freq.set(id, (freq.get(id) || 0) + 1);
    add(
      await byIds(
        [...freq.keys()]
          .sort((a, b) => freq.get(b) - freq.get(a) || (a < b ? -1 : 1))
          .slice(0, HOP_LIMIT),
        false,
        signal,
      ),
    );
    if (refs.length) {
      const stride = Math.ceil(refs.length / 8),
        probes = refs.filter((_, i) => i % stride === 0);
      add(await citing(probes, HOP_LIMIT / 2, "cited_by_count:desc", signal));
      add(await citing(probes, HOP_LIMIT / 2, "publication_date:desc", signal));
    }
    const coverage = {
      mode: "live",
      source: "OpenAlex",
      sampled_at: new Date().toISOString(),
      neighborhood_seed: seed.id,
      sample_size: Object.keys(works).length,
      reference_limit: REF_LIMIT,
      citer_limit: CITER_LIMIT,
      second_hop_limit: HOP_LIMIT,
      note: "仅统计当前样本中已匹配的引用；施引论文按高被引和最新两种顺序抽样。未收录、未匹配或未采到的引文均不计入。",
    };
    const missing = engine().missingMetadata(
      engine().buildGraph(seed.id, works, coverage),
    );
    const wanted = missing.slice(0, EVIDENCE_LIMIT);
    // Merged IDs may appear in batch results. Never replace a full relation record
    // with a name-only record, or treat the old ID as an observed new edge.
    for (const p of await byIds(wanted, true, signal))
      if (!works[p.id]) works[p.id] = p;
    for (const id of wanted.filter((id) => !works[id]).slice(0, 3)) {
      try {
        const p = parseWork(
          await openAlex("/works/" + id, { select: DETAIL }, signal),
          true,
        );
        if (p.id === id) works[id] = p;
      } catch (e) {
        if (e.status !== 404) throw e;
      }
    }
    aborted(signal);
    coverage.evidence_names_requested = wanted.length;
    coverage.evidence_names_unresolved = missing.filter(
      (id) => !works[id],
    ).length;
    return engine().buildGraph(seed.id, works, coverage);
  }

  let sample = null;
  async function dataset(signal) {
    if (sample) return sample;
    let d;
    try {
      const r = await fetch(sampleURL, { signal });
      if (!r.ok) throw Error();
      d = await r.json();
      if (d.seed !== demoSeed || !d.works?.[d.seed]) throw Error();
    } catch {
      aborted(signal);
      throw Error("无法读取随附的示例数据。请联网重新打开页面。");
    }
    return (sample = d);
  }
  async function exampleGraph(id, signal) {
    const d = await dataset(signal);
    if (!d.works[id] || d.works[id].metadata_only)
      throw Error("这篇论文没有收录在离线样本中。");
    return engine().buildGraph(id, d.works, {
      ...d.coverage,
      mode: "example",
      neighborhood_seed: d.seed,
    });
  }

  // Keep one history entry per paper, pointing to its most recently opened
  // version. The live graph and snapshot-based reconstruction are distinct keys.
  let database;
  function db() {
    if (database) return database;
    database = new Promise((resolve, reject) => {
      const req = indexedDB.open("paper-atlas-pages", 1);
      req.onupgradeneeded = () => {
        const d = req.result,
          g = d.createObjectStore("graphs", { keyPath: ["id", "mode"] });
        g.createIndex("doiMode", ["doi", "mode"]);
        d.createObjectStore("history", { keyPath: "id" });
        d.createObjectStore("abstracts");
        d.createObjectStore("searches");
      };
      req.onerror = () =>
        reject(Error("无法打开浏览器缓存。请允许此站点使用本地存储。"));
      req.onsuccess = () => {
        const d = req.result;
        d.onversionchange = () => {
          d.close();
          database = null;
        };
        resolve(d);
      };
    }).catch((e) => {
      database = null;
      throw e;
    });
    return database;
  }
  const read = async (store, key, { index, all = false } = {}) => {
    const d = await db();
    return new Promise((resolve, reject) => {
      const table = d.transaction(store).objectStore(store),
        target = index ? table.index(index) : table;
      const r = all ? target.getAll() : target.get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(Error("读取浏览器缓存失败，请重试。"));
    });
  };
  async function write(stores, queue, signal) {
    const d = await db();
    aborted(signal);
    await new Promise((resolve, reject) => {
      const tx = d.transaction(stores, "readwrite"),
        stop = () => {
          try {
            tx.abort();
          } catch {}
        };
      tx.oncomplete = () => {
        signal?.removeEventListener("abort", stop);
        resolve();
      };
      tx.onabort = tx.onerror = () => {
        signal?.removeEventListener("abort", stop);
        reject(
          signal?.aborted
            ? new DOMException("已取消请求。", "AbortError")
            : Error("无法保存到浏览器缓存。请检查此站点的存储权限和剩余空间。"),
        );
      };
      signal?.addEventListener("abort", stop, { once: true });
      queue(tx);
    });
  }
  const historyRow = (p, mode) => ({
    id: p.id,
    mode,
    paper: summary(p),
    opened: performance.timeOrigin + performance.now(),
  });
  async function recent() {
    return (await read("history", null, { all: true }))
      .sort((a, b) => b.opened - a.opened)
      .map((r) => r.paper);
  }
  async function storeGraph(graph, signal) {
    const p = graph.papers[graph.seed],
      mode = graph.coverage.mode;
    await write(
      ["graphs", "history", "abstracts"],
      (tx) => {
        tx.objectStore("graphs").put({
          id: p.id,
          mode,
          doi: p.doi?.toLowerCase() || "",
          graph,
        });
        tx.objectStore("history").put(historyRow(p, mode));
        const abs = tx.objectStore("abstracts");
        for (const item of Object.values(graph.papers))
          if (Object.hasOwn(item, "abstract")) abs.put(item.abstract, item.id);
      },
      signal,
    );
    return graph;
  }
  async function graph(q, signal) {
    let id = q.get("id"),
      doi = q.get("doi");
    if (!!id === !!doi) throw Error("请只指定一个 DOI 或 OpenAlex 论文编号。");
    if (id) id = normalizeId(id);
    if (doi) doi = normalizeDoi(doi);
    const isDemo = id === demoSeed || doi === demoDoi,
      fromExample = q.get("from_example") === "1";
    let mode = isDemo || fromExample ? "example" : "live";
    if (q.get("history") === "1" && id && !fromExample && !isDemo)
      mode = (await read("history", id))?.mode || "live";
    const saved = id
      ? await read("graphs", [id, mode])
      : await read("graphs", [doi, mode], { index: "doiMode" });
    if (saved) {
      await write(
        ["history"],
        (tx) =>
          tx
            .objectStore("history")
            .put(historyRow(saved.graph.papers[saved.id], mode)),
        signal,
      );
      return saved.graph;
    }
    if (isDemo || fromExample)
      return storeGraph(
        await exampleGraph(isDemo ? demoSeed : id, signal),
        signal,
      );
    const path = id
      ? "/works/" + id
      : "/works/https://doi.org/" +
        doi.split("/").map(encodeURIComponent).join("/");
    const seed = parseWork(
      await openAlex(path, { select: FIELDS }, signal),
      false,
    );
    return storeGraph(await collect(seed, signal), signal);
  }
  async function search(raw, signal) {
    const q = (raw || "").trim();
    if (!q || q.length > 512) throw Error("请输入不超过 512 字符的论文标题。");
    const k = titleKey(q),
      saved = await read("searches", k);
    if (saved)
      return {
        results: saved,
        notice: "来自本浏览器缓存的 OpenAlex 检索结果。",
      };
    let remote;
    try {
      remote = await list(
        { search: q, select: META, per_page: 8 },
        true,
        signal,
      );
    } catch (error) {
      aborted(signal);
      if (!(error instanceof SourceError)) throw error;
      const local = await localMatches(k, signal);
      if (!local.length) throw error;
      return {
        results: local,
        notice: error.message + " 仅列出本浏览器的本地匹配。",
      };
    }
    const merged = new Map(
      [...remote.map(summary), ...(await localMatches(k, signal))].map((p) => [
        p.id,
        p,
      ]),
    );
    const results = [...merged.values()];
    if (results.length)
      await write(
        ["searches"],
        (tx) => tx.objectStore("searches").put(results, k),
        signal,
      );
    return { results };
  }
  async function localMatches(k, signal) {
    // Search and cached history remain usable even if the optional demo asset is unavailable.
    const pool = await recent();
    let d = sample;
    if (!d) {
      try {
        d = await dataset(signal);
      } catch {
        aborted(signal);
      }
    }
    if (d) pool.push(summary(d.works[d.seed]));
    return [
      ...new Map(
        pool
          .filter((p) => titleKey(p.title || "").includes(k))
          .map((p) => [p.id, p]),
      ).values(),
    ];
  }
  async function abstract(raw, signal) {
    const id = normalizeId(raw),
      saved = await read("abstracts", id);
    if (saved !== undefined) return { id, abstract: saved };
    let work = sample?.works[id];
    if (!sample) {
      try {
        work = (await dataset(signal)).works[id];
      } catch {
        aborted(signal);
      }
    }
    let value;
    if (work && Object.hasOwn(work, "abstract")) value = work.abstract;
    else if (work && Object.hasOwn(work, INDEX))
      value = engine().decodeAbstract(work[INDEX]);
    else {
      const r = await openAlex(
        "/works/" + id,
        { select: "id," + INDEX },
        signal,
      );
      if (
        !Object.hasOwn(r, INDEX) ||
        (r[INDEX] !== null &&
          (!r[INDEX] ||
            typeof r[INDEX] !== "object" ||
            Array.isArray(r[INDEX])))
      )
        throw Error("OpenAlex 返回了无法读取的摘要索引。");
      value = engine().decodeAbstract(r[INDEX]);
    }
    await write(
      ["abstracts"],
      (tx) => tx.objectStore("abstracts").put(value, id),
      signal,
    );
    return { id, abstract: value };
  }
  async function request(path, signal) {
    aborted(signal);
    const u = new URL(path, document.baseURI),
      q = u.searchParams;
    switch (u.pathname) {
      case "/api/example":
        return exampleGraph(demoSeed, signal);
      case "/api/history":
        return { results: await recent() };
      case "/api/search":
        return search(q.get("q"), signal);
      case "/api/abstract":
        return abstract(q.get("id"), signal);
      case "/api/graph":
        return graph(q, signal);
      default:
        throw Error("接口不存在。");
    }
  }
  globalThis.PaperAtlasPages = Object.freeze({ request });
})();
