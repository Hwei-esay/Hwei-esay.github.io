// Pure browser counterpart to engine.py and abstracts.py. No network, DOM or storage.
(() => {
  "use strict";
  const GRAPH_LIMIT = 40, RANKING_LIMIT = 50;
  const empty = new Set();
  const byId = (a, b) => a < b ? -1 : a > b ? 1 : 0;  // OpenAlex ASCII IDs

  function decodeAbstract(index) {
    if (!index) return null;
    const positions = new Map(), gap = "[…]";
    for (const [word, places] of Object.entries(index)) {
      if (!word.trim() || !Array.isArray(places)) continue;
      for (const pos of places) {
        if (Number.isInteger(pos) && pos >= 0) {
          positions.set(pos, !positions.has(pos) || positions.get(pos) === word ? word : gap);
        }
      }
    }
    const words = [];
    let last = -1;
    for (const pos of [...positions.keys()].sort((a, b) => a - b)) {
      if (pos !== last + 1) words.push(gap);
      words.push(positions.get(pos));
      last = pos;
    }
    return words.join(" ") || null;
  }

  function label(paper, id) {
    if (!paper) return {id, title: id, metadata_missing: true, authors: [],
      year: null, venue: "", doi: "", cited_by_count: null};
    const {refs, metadata_only, abstract_inverted_index, ...result} = paper;
    // Missing key: not fetched. Explicit null: queried, no indexed abstract.
    if (Object.prototype.hasOwnProperty.call(paper, "abstract_inverted_index")) {
      result.abstract = decodeAbstract(abstract_inverted_index);
    }
    return result;
  }

  function addToIndex(index, key, value) {
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(value);
  }

  function intersect(left, right) {
    if (left.size > right.size) return intersect(right, left);
    const result = [];
    for (const key of left) if (right.has(key)) result.push(key);
    return result;
  }

  function buildGraph(seedId, works, coverage = {}) {
    const refs = new Map(), citers = new Map();
    for (const [id, work] of Object.entries(works)) {
      if (work.metadata_only) continue;
      const outbound = new Set(work.refs || []);
      outbound.delete(id);
      refs.set(id, outbound);
      for (const target of outbound) addToIndex(citers, target, id);
    }
    if (!refs.has(seedId)) throw new Error("中心论文没有可用于建图的引文记录");

    function compare(a, b) {
      const shared = [];
      let total = 0, channels = 0;
      for (const index of [refs, citers]) {
        const left = index.get(a) || empty, right = index.get(b) || empty;
        const overlap = intersect(left, right);
        shared.push(overlap);
        const union = left.size + right.size - overlap.length;
        if (union) { total += overlap.length / union; channels++; }
      }
      return [channels ? total / channels : 0, ...shared];
    }

    const scores = new Map([[seedId, 1]]);
    for (const id of refs.keys()) if (id !== seedId) {
      const [score] = compare(seedId, id);
      if (score > 0) scores.set(id, score);
    }
    const candidates = [...scores.keys()].filter(id => id !== seedId)
      .sort((a, b) => scores.get(b) - scores.get(a) || byId(a, b));
    const ids = [seedId, ...candidates.slice(0, GRAPH_LIMIT)];
    const needed = new Set(ids), edges = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const [source, target] = [ids[i], ids[j]];
        const [score, shared_refs, shared_citers] = compare(source, target);
        if (!(score > 0)) continue;
        for (const group of [shared_refs, shared_citers]) {
          group.sort(byId);
          for (const id of group) needed.add(id);
        }
        edges.push({source, target, score, shared_refs, shared_citers});
      }
    }

    function ranked(index) {
      const members = new Map();
      for (const member of ids) {
        for (const paper of index.get(member) || empty) addToIndex(members, paper, member);
      }
      const top = [...members.keys()].sort((a, b) =>
        members.get(b).size - members.get(a).size || byId(a, b)).slice(0, RANKING_LIMIT);
      for (const id of top) needed.add(id);
      return [top.map(id => ({id, members: [...members.get(id)].sort(byId)})), members.size];
    }

    const [prior, prior_total] = ranked(refs), [derivative, derivative_total] = ranked(citers);
    const papers = Object.fromEntries([...needed].sort(byId).map(id => [id, label(works[id], id)]));
    const nodes = ids.map(id => ({...papers[id], score: scores.get(id)}));
    return {seed: seedId, nodes, edges, prior, derivative, papers, coverage: {
      ...coverage, sample_size: refs.size, candidate_count: refs.size - 1, member_count: ids.length,
      graph_limit: GRAPH_LIMIT, ranking_limit: RANKING_LIMIT, prior_total, derivative_total,
      incoming_observed: (citers.get(seedId) || empty).size, refs_observed: refs.get(seedId).size
    }};
  }

  function missingMetadata(graph) {
    const missing = new Set(Object.keys(graph.papers).filter(id => graph.papers[id].metadata_missing));
    const freq = new Map();
    for (const edge of graph.edges) {
      for (const group of [edge.shared_refs, edge.shared_citers]) {
        for (const id of group) freq.set(id, (freq.get(id) || 0) + 1);
      }
    }
    const result = new Set();
    for (const table of [graph.prior, graph.derivative]) {
      for (const {id} of table) if (missing.has(id)) result.add(id);
    }
    for (const id of [...missing].sort((a, b) =>
      (freq.get(b) || 0) - (freq.get(a) || 0) || byId(a, b))) result.add(id);
    return [...result];
  }

  globalThis.PaperAtlasEngine = Object.freeze({buildGraph, missingMetadata, decodeAbstract});
})();
