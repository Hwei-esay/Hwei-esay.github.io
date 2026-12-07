/* Independent view of the observed similarity graph. Nothing here changes its evidence or scores. */
const PaperNetwork = (() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const quantile = (sorted, p) =>
    sorted.length ? sorted[Math.round(p * (sorted.length - 1))] : 0;
  const key = (a, b) => (a < b ? a + ":" + b : b + ":" + a);

  // Global score sets line weight. Mutual neighborhood ranks choose the visible pairs,
  // so a highly cited hub cannot monopolize every other paper's visible neighbors.
  function topology(nodes, evidence) {
    const ids = new Set(nodes.map((n) => n.id)),
      ranked = new Map(nodes.map((n) => [n.id, []]));
    const pairs = evidence
      .filter(
        (e) =>
          ids.has(e.source) &&
          ids.has(e.target) &&
          e.source !== e.target &&
          e.score > 0,
      )
      .map((e) => ({
        raw: e,
        source: e.source,
        target: e.target,
        score: e.score,
        key: key(e.source, e.target),
      }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    for (const e of pairs) {
      ranked.get(e.source).push(e);
      ranked.get(e.target).push(e);
    }
    for (const [id, rows] of ranked) {
      rows.forEach((e, i) => {
        e[id === e.source ? "left" : "right"] = i + 1;
      });
    }
    const values = pairs.map((e) => e.score).reverse(),
      high = quantile(values, 0.985) || 1;
    for (const e of pairs) {
      e.weight = clamp(e.score / high);
      e.mutual = 1 / Math.sqrt(e.left * e.right);
      e.affinity = 0.55 * e.weight + 0.45 * Math.sqrt(e.mutual);
    }
    const order = [...pairs].sort(
      (a, b) => b.affinity - a.affinity || a.key.localeCompare(b.key),
    );
    const parent = new Map(nodes.map((n) => [n.id, n.id])),
      degree = new Map(nodes.map((n) => [n.id, 0]));
    const root = (id) => {
      while (parent.get(id) !== id) id = parent.get(id);
      return id;
    };
    const picked = new Set(),
      add = (e) => {
        if (!picked.has(e)) {
          picked.add(e);
          for (const id of [e.source, e.target])
            degree.set(id, degree.get(id) + 1);
        }
      };
    for (const e of order) {
      const x = root(e.source),
        y = root(e.target);
      if (x !== y) {
        parent.set(x, y);
        add(e);
      }
    }
    const tree = new Set(picked);
    const limit = Math.max(5, Math.ceil(Math.sqrt(nodes.length) * 3.5)),
      budget = Math.ceil(nodes.length * 7.3);
    for (const e of order) {
      if (picked.size >= budget) break;
      if (degree.get(e.source) < limit && degree.get(e.target) < limit) add(e);
    }
    const visible = [...picked].sort(
      (a, b) => a.score - b.score || a.key.localeCompare(b.key),
    );
    // Strong mutual pairs constrain layout. The display can additionally show weaker context.
    // Match the broad observed range in strokes, not the source site's undisclosed score formula.
    // Equal similarities keep equal strokes even when stable pair ordering differs.
    for (let i = 0; i < visible.length; ) {
      let j = i + 1;
      while (j < visible.length && visible[j].score === visible[i].score) j++;
      const t = (i + j - 1) / (2 * Math.max(1, visible.length - 1));
      const map = (values) => {
        const part = Math.min(3, Math.floor(4 * t));
        return (
          values[part] + (values[part + 1] - values[part]) * (4 * t - part)
        );
      };
      for (let h = i; h < j; h++) {
        visible[h].opacity = map([0.043, 0.087, 0.227, 0.94, 1]);
        visible[h].width = map([0.12, 0.15, 0.22, 0.36, 1.95]);
      }
      i = j;
    }
    const layout = visible.filter(
      (e) => tree.has(e) || Math.sqrt(e.left * e.right) <= 4.5,
    );
    return { visible, layout };
  }

  // Weighted graph-geodesic stress layout (independent of origin/selected paper).
  // A pair that shares strong neighborhoods wants to be close; weak bridges cost more.
  function geometry(nodes, links, w, h) {
    const count = nodes.length,
      index = new Map(nodes.map((n, i) => [n.id, i]));
    const d = Array.from({ length: count }, (_, i) =>
      Array.from({ length: count }, (_, j) => (i === j ? 0 : Infinity)),
    );
    for (const e of links) {
      const i = index.get(e.source),
        j = index.get(e.target);
      d[i][j] = d[j][i] = 0.45 + 2.3 * (1 - e.affinity) ** 1.5;
    }
    for (let k = 0; k < count; k++)
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++)
          d[i][j] = d[j][i] = Math.min(d[i][j], d[i][k] + d[k][j]);
    const finite = d.flat().filter(Number.isFinite);
    const diameter = Math.max(1, ...finite);
    for (let i = 0; i < count; i++)
      for (let j = 0; j < count; j++)
        if (!Number.isFinite(d[i][j])) d[i][j] = 1.6 * diameter;
    // Landmark projection initializes two independent network dimensions before stress relaxation.
    function axis(dist) {
      let a = 0,
        b = 0;
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++)
          if (dist[i][j] > dist[a][b]) {
            a = i;
            b = j;
          }
      const ab = dist[a][b] || 1;
      return nodes.map(
        (_, i) => (dist[a][i] ** 2 + ab ** 2 - dist[b][i] ** 2) / (2 * ab),
      );
    }
    let xs = axis(d);
    const residual = d.map((row, i) =>
      row.map((v, j) => Math.sqrt(Math.max(0, v * v - (xs[i] - xs[j]) ** 2))),
    );
    let ys = axis(residual).map((v, i) => v + 0.015 * Math.sin(i * 2.39996));
    for (let step = 0; step < 100; step++) {
      const X = [],
        Y = [];
      for (let i = 0; i < count; i++) {
        let a = 0,
          b = 0,
          m = 0;
        for (let j = 0; j < count; j++)
          if (i !== j) {
            const dx = xs[i] - xs[j],
              dy = ys[i] - ys[j],
              target = d[i][j],
              f = target / Math.max(0.00001, Math.hypot(dx, dy)),
              weight = 1 / (target * target);
            a += weight * (xs[j] + dx * f);
            b += weight * (ys[j] + dy * f);
            m += weight;
          }
        X.push(m ? (0.6 * a) / m + 0.4 * xs[i] : 0);
        Y.push(m ? (0.6 * b) / m + 0.4 * ys[i] : 0);
      }
      xs = X;
      ys = Y;
    }
    // Rotate the principal axis to use the long side without stretching neighborhoods.
    const mean = (a) => a.reduce((x, y) => x + y, 0) / count;
    const mx = mean(xs),
      my = mean(ys);
    xs = xs.map((v) => v - mx);
    ys = ys.map((v) => v - my);
    let xx = 0,
      yy = 0,
      xy = 0;
    for (let i = 0; i < count; i++) {
      xx += xs[i] * xs[i];
      yy += ys[i] * ys[i];
      xy += xs[i] * ys[i];
    }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy) + (w < h ? Math.PI / 2 : 0),
      c = Math.cos(angle),
      s = Math.sin(angle);
    const X = xs.map((x, i) => x * c + ys[i] * s),
      Y = ys.map((y, i) => y * c - xs[i] * s);
    const xmin = Math.min(...X),
      xmax = Math.max(...X),
      ymin = Math.min(...Y),
      ymax = Math.max(...Y);
    const padX = w < 440 ? 33 : 53,
      padY = 64;
    const sx = (w - 2 * padX) / Math.max(0.2, xmax - xmin),
      sy = (h - 2 * padY) / Math.max(0.2, ymax - ymin);
    const scaleX = Math.min(sx, sy * 1.18),
      scaleY = Math.min(sy, sx * 1.18);
    for (let i = 0; i < count; i++) {
      nodes[i].x = (X[i] - (xmax + xmin) / 2) * scaleX;
      nodes[i].y = (Y[i] - (ymax + ymin) / 2) * scaleY;
    }
    // Limit severe occlusion without turning the map into an equal-spaced point grid.
    for (let step = 0; step < 40; step++)
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++) {
          const a = nodes[i],
            b = nodes[j],
            dx = a.x - b.x || 0.01,
            dy = a.y - b.y,
            l = Math.hypot(dx, dy),
            margin = 0.71 * (a.r + b.r) + 1;
          if (l >= margin) continue;
          const k = (0.36 * (margin - l)) / l;
          a.x += dx * k;
          a.y += dy * k;
          b.x -= dx * k;
          b.y -= dy * k;
        }
    return nodes;
  }

  // Highlight an *existing* route. Direct links win, then fewest hops, then
  // maximum product of measured similarities among equally short routes.
  function focusPath(edges, seed, target) {
    if (!target || target === seed) return new Set();
    const adjacency = new Map(),
      keep = (id, e) => {
        if (!adjacency.has(id)) adjacency.set(id, []);
        adjacency.get(id).push(e);
      };
    for (const e of edges) {
      keep(e.source, e);
      keep(e.target, e);
    }
    const depth = new Map([[seed, 0]]),
      strength = new Map([[seed, 0]]),
      via = new Map();
    let frontier = [seed],
      hops = 0;
    while (frontier.length && !depth.has(target)) {
      const next = new Set();
      hops++;
      for (const id of frontier)
        for (const e of adjacency.get(id) || []) {
          const to = e.source === id ? e.target : e.source,
            level = depth.get(to);
          if (level != null && level < hops) continue;
          const score =
            strength.get(id) + Math.log(Math.max(Number.EPSILON, e.score));
          if (level === hops && score <= strength.get(to)) continue;
          depth.set(to, hops);
          strength.set(to, score);
          via.set(to, [id, e.key]);
          next.add(to);
        }
      frontier = [...next].sort();
    }
    const result = new Set();
    for (let id = target; via.has(id); ) {
      const [prev, k] = via.get(id);
      result.add(k);
      id = prev;
    }
    return result;
  }

  function draw({
    host,
    nodes: papers,
    edges,
    seed,
    years,
    titleOf,
    yearOf,
    fmt,
    onPaper,
    onEdge,
  }) {
    const w = host.clientWidth,
      h = host.clientHeight,
      n = papers.length,
      scale = clamp(Math.min(w / 0.95, h) / 640, 0.58, 1.6);
    const maxCit = Math.max(
      1,
      ...papers.map((n) => Number(n.cited_by_count) || 0),
    );
    const nodes = papers.map((p) => ({
      ...p,
      r:
        scale *
        (8 +
          62 * (Math.max(0, Number(p.cited_by_count) || 0) / maxCit) ** 0.31),
    }));
    const { visible, layout } = topology(nodes, edges);
    geometry(nodes, layout, w, h);
    const byId = new Map(nodes.map((n) => [n.id, n])),
      svg = d3
        .select(host)
        .append("svg")
        .attr("role", "group")
        .attr(
          "aria-label",
          "论文关系网络。圆面积随被引次数增加，颜色为发表年份；点击节点或细线可核查详情。",
        );
    const scene = svg.append("g"),
      zoom = d3
        .zoom()
        .scaleExtent([0.12, 7])
        .on("zoom", (ev) => {
          scene.attr("transform", ev.transform);
          positionLabels();
        });
    svg.call(zoom).on("dblclick.zoom", null);
    const lines = scene
      .append("g")
      .attr("class", "lines")
      .selectAll("g")
      .data(visible)
      .join("g")
      .attr("class", "edge");
    lines
      .append("line")
      .attr("class", "graph-edge")
      .attr("stroke", "#415153")
      .attr("pointer-events", "none");
    lines
      .append("line")
      .attr("class", "edge-hit")
      .attr("stroke", "transparent")
      .attr("stroke-width", 8)
      .attr("pointer-events", "stroke")
      .on("click", (event, e) => {
        event.stopPropagation();
        onEdge(e.raw);
      })
      .append("title")
      .text(
        (e) =>
          titleOf(byId.get(e.source)) + " ↔ " + titleOf(byId.get(e.target)),
      );
    const y0 = years.length ? Math.min(...years) : null,
      y1 = years.length ? Math.max(...years) : null;
    const yearColor = d3.interpolateRgb("#c9d8d8", "#004445");
    const col = (p) =>
      !yearOf(p) || !y0
        ? "#a2aaad"
        : yearColor(y0 === y1 ? 0.7 : clamp((p.year - y0) / (y1 - y0)));
    let hovered = null,
      selected = seed,
      edgeKey = null,
      selectedEdge = null;
    const node = scene
      .append("g")
      .selectAll("g")
      .data([...nodes].sort((a, b) => b.r - a.r))
      .join("g")
      .attr("class", "graph-node")
      .attr("data-paper", (d) => d.id)
      .attr("role", "button")
      .attr("tabindex", "0")
      .attr("aria-label", titleOf);
    node
      .append("title")
      .text((p) =>
        [titleOf(p), yearOf(p), "被引 " + fmt(p.cited_by_count)]
          .filter(Boolean)
          .join(" · "),
      );
    node
      .append("circle")
      .attr("class", "point")
      .attr("r", (p) => p.r)
      .attr("fill", col)
      .attr("fill-opacity", 0.79)
      .attr("stroke", "#fff")
      .attr("stroke-opacity", 0.35)
      .attr("stroke-width", 1.35);
    node
      .append("circle")
      .attr("class", "ring")
      .attr("r", (p) => p.r + 0.6)
      .attr("fill", "none")
      .attr("pointer-events", "none");
    const label = (p) => {
      const a = (p.authors?.[0] || "").trim();
      const surname =
        (a.includes(",") ? a.split(",")[0] : a.split(/\s+/).at(-1)) || "";
      return [surname, p.year].filter(Boolean).join(", ") || "未署名";
    };
    const labels = scene
      .append("g")
      .attr("pointer-events", "none")
      .selectAll("text")
      .data(nodes)
      .join("text")
      .attr("text-anchor", "middle")
      .attr("class", (p) => "node-text" + (p.id === seed ? " origin" : ""))
      .text(label);
    const labelSizes = new Map();
    labels.each(function (p) {
      labelSizes.set(p.id, this.getComputedTextLength());
    });
    function positionLabels() {
      const z = d3.zoomTransform(svg.node()).k,
        tr = d3.zoomTransform(svg.node()),
        boxes = [];
      // Place author-year labels near their paper, trying alternate offsets before dropping a collision.
      const sorted = [...nodes].sort(
        (a, b) =>
          Number(b.id === seed) - Number(a.id === seed) ||
          b.r - a.r ||
          a.id.localeCompare(b.id),
      );
      const positions = new Map();
      for (const p of sorted) {
        const width = labelSizes.get(p.id) || 40,
          offset = Math.min(13, p.r * 0.48);
        const options = [-offset, 4, offset + 4, p.r + 10, -p.r - 3];
        const labelHeight = 13;
        let first = null;
        for (const dy of options) {
          const x = p.x,
            y = p.y + dy,
            box = {
              l: x - width / 2 - 1,
              r: x + width / 2 + 1,
              t: y - labelHeight,
              b: y + 2,
            };
          if (!first) first = { x, y };
          if ((box.l * z + tr.x < 1 || box.r * z + tr.x > w - 1) && z < 1.1)
            continue;
          if (
            boxes.some(
              (b) => box.l < b.r && box.r > b.l && box.t < b.b && box.b > b.t,
            )
          )
            continue;
          positions.set(p.id, { x, y });
          boxes.push(box);
          break;
        }
        if (!positions.has(p.id) && [hovered, selected, seed].includes(p.id))
          positions.set(p.id, first);
      }
      labels
        .attr("display", (p) => (positions.has(p.id) ? null : "none"))
        .attr("x", (p) => positions.get(p.id)?.x ?? p.x)
        .attr("y", (p) => positions.get(p.id)?.y ?? p.y);
    }
    function mark(sel = selected, edge = null) {
      selected = sel;
      selectedEdge = edge;
      edgeKey = edge ? key(edge.source, edge.target) : null;
      const focus = hovered || (!edgeKey ? selected : null);
      const path =
        edgeKey && !hovered
          ? new Set([edgeKey])
          : focusPath(visible, seed, focus);
      node
        .classed("selected", (p) => p.id === selected)
        .classed("hovered", (p) => p.id === hovered)
        .attr("aria-pressed", (p) => (p.id === selected ? "true" : "false"));
      node
        .select(".ring")
        .attr("stroke", (p) =>
          p.id === seed
            ? "#7a306c"
            : p.id === selected || p.id === hovered
              ? "#fff"
              : "none",
        )
        .attr("stroke-opacity", (p) => (p.id === seed ? 0.72 : 0.93))
        .attr("stroke-width", (p) => (p.id === seed ? 3 : 2.1));
      labels.classed("selected", (p) => p.id === selected || p.id === hovered);
      // No data joins on selection: a highlight never adds an edge or changes its endpoints.
      lines
        .select(".graph-edge")
        .classed("route-edge", (e) => path.has(e.key))
        .attr("stroke", (e) => (path.has(e.key) ? "#005082" : "#5e5e5e"))
        .attr("stroke-width", (e) => e.width + (path.has(e.key) ? 0.9 : 0))
        .attr("opacity", (e) =>
          Math.min(1, e.opacity + (path.has(e.key) ? 0.35 : 0)),
        );
      positionLabels();
    }
    function redraw() {
      lines
        .selectAll("line")
        .attr("x1", (e) => byId.get(e.source).x)
        .attr("y1", (e) => byId.get(e.source).y)
        .attr("x2", (e) => byId.get(e.target).x)
        .attr("y2", (e) => byId.get(e.target).y);
      node.attr("transform", (p) => "translate(" + p.x + "," + p.y + ")");
      positionLabels();
    }
    function fit() {
      const x0 = Math.min(
          ...nodes.map(
            (p) => p.x - Math.max(p.r, (labelSizes.get(p.id) || 40) / 2) - 3,
          ),
        ),
        x1 = Math.max(
          ...nodes.map(
            (p) => p.x + Math.max(p.r, (labelSizes.get(p.id) || 40) / 2) + 3,
          ),
        ),
        y0 = Math.min(...nodes.map((p) => p.y - p.r - 3)),
        y1 = Math.max(...nodes.map((p) => p.y + p.r + 3));
      const k = Math.min(
        1.12,
        (w - 16) / Math.max(65, x1 - x0),
        (h - 87) / Math.max(65, y1 - y0),
      );
      svg.call(
        zoom.transform,
        d3.zoomIdentity
          .translate(
            w / 2 - (k * (x0 + x1)) / 2,
            h / 2 + 2 - (k * (y0 + y1)) / 2,
          )
          .scale(k),
      );
    }
    function hover(id) {
      if (id === hovered) return;
      hovered = id;
      mark(selected, selectedEdge);
    }
    node
      .on("pointerenter", (evt, p) => {
        if (evt.pointerType !== "touch") hover(p.id);
      })
      .on("pointerleave", () => hover(null))
      .on("focus", (_, p) => hover(p.id))
      .on("blur", () => hover(null))
      .on("click", (evt, p) => {
        evt.stopPropagation();
        if (!evt.defaultPrevented) onPaper(p.id);
      })
      .on("keydown", (evt, p) => {
        if (evt.key === "Enter" || evt.key === " ") {
          evt.preventDefault();
          onPaper(p.id);
        }
      });
    node.call(
      d3
        .drag()
        .container(() => scene.node())
        .on("drag", (evt, p) => {
          p.x = evt.x;
          p.y = evt.y;
          redraw();
        }),
    );
    redraw();
    fit();
    mark();
    return {
      mark,
      hover,
      fit,
      scale: (k) => svg.call(zoom.scaleBy, k),
      count: visible.length,
    };
  }
  return { draw, topology, geometry, focusPath };
})();
if (typeof module !== "undefined" && module.exports)
  module.exports = PaperNetwork;
