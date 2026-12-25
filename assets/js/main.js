document.addEventListener("DOMContentLoaded", () => {
  const themeButtons = [...document.querySelectorAll(".theme-toggle")];
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const applyTheme = (theme, persist = true) => {
    document.documentElement.dataset.theme = theme;
    themeButtons.forEach((button) => button.setAttribute("aria-pressed", String(theme === "dark")));
    if (themeMeta) themeMeta.content = theme === "dark" ? "#0b0f12" : "#f3f6f8";
    if (persist) localStorage.setItem("hwei-theme", theme);
  };

  applyTheme(document.body.classList.contains("site-page") ? "dark" : (document.documentElement.dataset.theme || "light"), false);
  themeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
  });

  const linksProse = document.querySelector(".links-page .prose");

  if (linksProse) {
    const directory = document.createElement("div");
    directory.className = "links-directory";
    const filters = document.createElement("div");
    filters.className = "links-filters";
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "按用途筛选");
    const menu = document.createElement("select");
    menu.setAttribute("aria-label", "选择分类");
    const search = document.createElement("label");
    search.className = "links-search";
    search.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
      <input id="site-search" type="search" placeholder="搜索链接" aria-label="搜索名称、用途或网址">
      <kbd aria-hidden="true">/</kbd>`;
    const input = search.querySelector("input");
    const heading = linksProse.previousElementSibling;
    heading.append(search, menu);
    const empty = document.createElement("div");
    empty.hidden = true;
    empty.className = "empty-state";
    empty.innerHTML = '没有找到匹配的链接。<button type="button">重置筛选</button>';
    const status = document.createElement("span");
    status.className = "sr-only";
    status.setAttribute("role", "status");
    directory.append(filters, status, empty);

    const groups = [];
    for (const node of linksProse.children) {
      if (node.tagName === "H2") {
        const section = document.createElement("section");
        section.className = "link-group";
        const name = node.textContent.trim();
        const title = document.createElement("h2");
        title.id = node.id;
        title.textContent = name;
        const count = document.createElement("span");
        title.append(count);
        section.setAttribute("aria-labelledby", title.id);
        section.append(title);
        directory.append(section);
        groups.push({ section, name, count, entries: [] });
      }
      if (node.tagName !== "H3") continue;
      const anchor = node.querySelector("a");
      const group = groups[groups.length - 1];
      if (!anchor || !group) continue;
      const next = node.nextElementSibling;
      const description = next?.tagName === "P" ? next.textContent.trim() : "";
      const row = document.createElement("a");
      row.className = "link-row";
      row.href = anchor.href;
      row.id = node.id;
      row.title = anchor.href;
      const label = document.createElement("h3");
      label.textContent = anchor.textContent.trim();
      const detail = document.createElement("p");
      detail.textContent = description;
      const arrow = document.createElement("span");
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = anchor.origin === location.origin ? "→" : "↗";
      row.append(label, arrow, detail);
      group.section.append(row);
      group.entries.push({ row, text: [group.name, label.textContent, description, anchor.href].join(" ").toLowerCase() });
    }

    const buttons = ["全部", ...groups.map(group => group.name)].map((name, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = name;
      button.onclick = () => { menu.selectedIndex = index; update(); };
      filters.append(button);
      menu.add(new Option(index ? name : "全部分类", String(index)));
      return button;
    });

    function update() {
      const terms = input.value.trim().toLowerCase().split(/\s+/);
      const selected = menu.selectedIndex;
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === selected)));
      let total = 0;
      groups.forEach((group, i) => {
        let count = 0;
        for (const { row, text } of group.entries) {
          row.hidden = !terms.every(term => text.includes(term));
          if (!row.hidden) count++;
        }
        group.section.hidden = !count || (selected !== 0 && selected !== i + 1);
        group.count.textContent = count;
        if (!group.section.hidden) total += count;
      });
      status.textContent = `找到 ${total} 个链接`;
      empty.hidden = total > 0;
    }

    menu.onchange = input.oninput = update;
    empty.querySelector("button").onclick = () => {
      input.value = "";
      menu.selectedIndex = 0;
      update();
      input.focus();
    };
    document.addEventListener("keydown", event => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey ||
          event.target.matches("input, select, textarea, [contenteditable]")) return;
      event.preventDefault();
      input.focus();
    });
    linksProse.replaceWith(directory);
    update();
    if (location.hash === "#site-search") input.focus();
    return;
  }

  const toc = document.querySelector("#article-toc");
  const article = document.querySelector(".article-content");

  if (toc && article) {
    const headings = [...article.querySelectorAll("h2, h3")];
    if (headings.length === 0) {
      toc.innerHTML = '<span class="muted">no sections</span>';
    } else {
      const list = document.createElement("ol");
      headings.forEach((heading, index) => {
        if (!heading.id) heading.id = `section-${index + 1}`;
        const item = document.createElement("li");
        if (heading.tagName === "H3") item.className = "toc-subitem";
        const link = document.createElement("a");
        link.href = `#${heading.id}`;
        link.textContent = heading.textContent;
        item.appendChild(link);
        list.appendChild(item);
      });
      toc.replaceChildren(list);

      const tocLinks = [...toc.querySelectorAll("a")];
      const observer = new IntersectionObserver((entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (!visible) return;
        tocLinks.forEach((link) => link.classList.toggle("is-current", link.hash === `#${visible.target.id}`));
      }, { rootMargin: "-10% 0px -75%", threshold: 0 });
      headings.forEach((heading) => observer.observe(heading));
    }
  }

  const filterButtons = [...document.querySelectorAll(".filter-button")];
  const archiveRows = [...document.querySelectorAll(".archive-row")];
  const searchInput = document.querySelector("#site-search");
  const emptyState = document.querySelector(".empty-state");
  let activeFilter = "all";

  const applyFilters = () => {
    const query = searchInput?.value.trim().toLocaleLowerCase() || "";
    let visibleCount = 0;

    archiveRows.forEach((row) => {
      const categories = (row.dataset.categories || "").split(",");
      const searchable = (row.dataset.search || row.textContent).toLocaleLowerCase();
      const matchesFilter = activeFilter === "all" || categories.includes(activeFilter);
      const matchesSearch = !query || searchable.includes(query);
      row.hidden = !matchesFilter || !matchesSearch;
      if (!row.hidden) visibleCount += 1;
    });

    if (emptyState) emptyState.hidden = visibleCount !== 0;
  };

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.filter;
      filterButtons.forEach((item) => {
        const active = item === button;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      applyFilters();
    });
  });

  searchInput?.addEventListener("input", applyFilters);
  if (window.location.hash === "#site-search" && searchInput) {
    window.requestAnimationFrame(() => searchInput.focus());
  }
});
