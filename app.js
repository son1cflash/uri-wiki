(function () {
  "use strict";
  const C = window.WIKI_CONFIG;
  const { parse, esc } = window.WikiParser;
  const API = `https://api.github.com/repos/${C.owner}/${C.repo}`;
  const GH = `https://github.com/${C.owner}/${C.repo}`;
  const $doc = document.getElementById("doc");
  const sidebar = document.createElement("aside");
  sidebar.className = "wiki-sidebar";
  sidebar.setAttribute("aria-label", "문서 탐색");
  $doc.after(sidebar);
  function renderSidebar(idx) {
    const recent = (idx.recent || []).filter(r => r.s !== "D");
    const seen = new Set();
    const rows = recent.filter(r => !seen.has(r.t) && seen.add(r.t)).slice(0, 8);
    sidebar.innerHTML = '<section class="side-panel"><h2>최근 변경 <a href="#/recent" aria-label="최근 변경 전체 보기">›</a></h2>' +
      (rows.length ? '<ul>' + rows.map(r => '<li><a href="' + docLink(r.t) + '">' + esc(r.t) + '</a><time>' + esc(ago(r.d)) + '</time></li>').join("") + '</ul>' : '<p class="hint">최근 변경 기록이 없어요.</p>') +
      '</section><section class="side-panel"><h2>문서 탐색</h2><ul><li><a href="#/all">모든 문서</a></li><li><a href="#/random">랜덤 문서</a></li><li><a href="' + docLink("분류:세상탈출 멤버") + '">멤버 목록</a></li></ul></section>';
  }

  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  const pathOf = (t) => `${C.dir}/${t}.txt`;
  const docLink = (t) => "#/w/" + encodeURIComponent(t);
  const editUrl = (t) => `${GH}/edit/${C.branch}/${encPath(pathOf(t))}`;
  const historyUrl = (t) => `${GH}/commits/${C.branch}/${encPath(pathOf(t))}`;
  const newUrl = (t) =>
    `${GH}/new/${C.branch}/${encPath(C.dir)}?filename=${encodeURIComponent(t + ".txt")}` +
    `&value=${encodeURIComponent(template(t))}`;

  function template(t) {
    if (t.startsWith("분류:")) return `[[분류:분류]]\n'''${t}'''에 속한 문서들이 아래에 자동으로 나와요.\n`;
    return `[[분류:${"미분류"}]]\n[목차]\n== 개요 ==\n'''${t}'''은(는) \n\n== 여담 ==\n * \n`;
  }

  document.getElementById("logo").textContent = C.name;
  document.getElementById("foot-name").textContent = C.name;
  document.getElementById("foot-repo").href = GH;

  // ---------- 데이터 ----------
  let INDEX = null; // { docs: [{t, c, m, a}], recent: [...] }
  let indexAt = 0;

  async function loadIndex(force) {
    if (INDEX && !force && Date.now() - indexAt < 30000) return INDEX;
    try {
      const r = await fetch("index.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      INDEX = await r.json();
    } catch (e) {
      INDEX = INDEX || { docs: [], recent: [], offline: true };
    }
    indexAt = Date.now();
    INDEX.byTitle = new Map(INDEX.docs.map((d) => [d.t, d]));
    renderSidebar(INDEX);
    return INDEX;
  }

  // 문서 내용: GitHub API(바로 반영) → 실패하면 사이트에 올라간 파일
  async function loadDoc(title) {
    try {
      const r = await fetch(`${API}/contents/${encPath(pathOf(title))}?ref=${C.branch}`, {
        headers: { Accept: "application/vnd.github.raw" },
        cache: "no-store",
      });
      if (r.ok) return await r.text();
    } catch (e) { /* 아래로 */ }
    const d = INDEX && INDEX.byTitle.get(title);
    if (d) return d.c;
    try {
      const r = await fetch(encPath(pathOf(title)) + "?t=" + Date.now(), { cache: "no-store" });
      if (r.ok) return await r.text();
    } catch (e) { /* 없음 */ }
    return null;
  }

  const catsOf = (src) => {
    const out = [];
    (src || "").replace(/\[\[분류:\s*([^\]|#]+?)\s*(?:\|[^\]]*)?\]\]/g, (_, c) => { out.push(c); return ""; });
    return out;
  };

  const fmtTime = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return "방금";
    if (s < 3600) return Math.floor(s / 60) + "분 전";
    if (s < 86400) return Math.floor(s / 3600) + "시간 전";
    if (s < 86400 * 30) return Math.floor(s / 86400) + "일 전";
    return fmtTime(iso).slice(0, 10);
  };

  // ---------- 화면 ----------
  function setTitle(t) { document.title = t ? `${t} - ${C.name}` : C.name; }

  function head(title, buttons, sub) {
    return `<div class="doc-head"><div class="doc-heading"><h1 class="doc-title">${esc(title)}</h1>${sub ? `<div class="doc-sub">${sub}</div>` : ""}</div>` +
      `<div class="doc-btns">${buttons || ""}</div></div>`;
  }
  const btn = (href, label, ext) =>
    `<a class="btn" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${label}</a>`;

  async function showDoc(title) {
    title = title.replace(/\s+/g, " ").trim();
    setTitle(title);
    $doc.classList.toggle("doc-home", title === C.frontPage);
    $doc.innerHTML = `<p class="loading">불러오는 중…</p>`;
    const idx = await loadIndex();
    const src = await loadDoc(title);
    const exists = (t) => (idx.offline ? null : idx.byTitle.has(t) || t === title);
    const isCat = title.startsWith("분류:");

    if (src == null && !isCat) {
      $doc.innerHTML = head(title) +
        `<div class="missing-box"><p>'<b>${esc(title)}</b>' 문서가 아직 없어요.</p>` +
        `<p>${btn(newUrl(title), "✏️ 새 문서 만들기", true)}</p>` +
        `<p class="hint">GitHub에서 내용을 쓰고 <b>Commit changes</b>를 누르면 저장돼요. 저장 후 이 페이지를 새로고침하세요.</p></div>` +
        searchResultsHtml(title, idx, true);
      return;
    }

    const res = parse(src || "", { link: docLink, exists, noAutoToc: title === C.frontPage });
    const meta = idx.byTitle.get(title);
    const sub = meta && meta.m ? `최근 수정 시각: ${fmtTime(meta.m)}${meta.a ? " · " + esc(meta.a) : ""}` : "";
    const buttons =
      (src != null ? btn(editUrl(title), "편집", true) : btn(newUrl(title), "만들기", true)) +
      btn("#/backlinks/" + encodeURIComponent(title), "역링크") +
      (src != null ? btn(historyUrl(title), "역사", true) : "");

    let catList = "";
    if (isCat) {
      const name = title.slice(3);
      const members = idx.docs.filter((d) => catsOf(d.c).includes(name)).map((d) => d.t).sort(ko);
      const subs = members.filter((t) => t.startsWith("분류:"));
      const pages = members.filter((t) => !t.startsWith("분류:"));
      catList =
        (subs.length ? `<h2 class="wh">하위 분류</h2>${listHtml(subs)}` : "") +
        `<h2 class="wh">"${esc(name)}" 분류에 속하는 문서 (${pages.length}개)</h2>${listHtml(pages)}`;
    }

    const cats = res.categories.length
      ? `<div class="cats">분류: ${res.categories.map((c) => `<a class="wl${exists("분류:" + c) === false ? " missing" : ""}" href="${docLink("분류:" + c)}">${esc(c)}</a>`).join(" · ")}</div>`
      : "";

    $doc.innerHTML = head(title, buttons, sub) + cats + `<div class="content">${res.html}</div>` + catList;
    // Keep member source documents editable without requiring layout markup.
    if (res.categories.includes("세상탈출 멤버") || title === "세상탈출") {
      const box = [...$doc.querySelectorAll(".content > .wikibox")].find(b =>
        b.children.length === 1 && b.firstElementChild.matches(".tablewrap") &&
        b.querySelector("table.wtable"));
      if (box) {
        const tableWrap = box.firstElementChild;
        tableWrap.classList.add("profilebox");
        tableWrap.querySelector("table").classList.add("infobox");
        box.replaceWith(tableWrap);
      }
    }
  }

  const ko = (a, b) => a.localeCompare(b, "ko");
  const listHtml = (titles) =>
    titles.length
      ? `<ul class="plain cols">${titles.map((t) => `<li><a class="wl" href="${docLink(t)}">${esc(t)}</a></li>`).join("")}</ul>`
      : `<p class="hint">아직 없어요.</p>`;

  async function showRecent() {
    setTitle("최근 변경");
    $doc.innerHTML = `<p class="loading">불러오는 중…</p>`;
    const idx = await loadIndex(true);
    const rows = (idx.recent || []).map((r) => {
      const kind = r.s === "A" ? '<span class="tag new">새 문서</span>' : r.s === "D" ? '<span class="tag del">삭제</span>' : "";
      return `<tr><td><a class="wl" href="${docLink(r.t)}">${esc(r.t)}</a> ${kind}` +
        `<div class="msg">${esc(r.msg || "")}</div></td><td class="who">${esc(r.a || "")}</td>` +
        `<td class="when" title="${esc(fmtTime(r.d))}">${ago(r.d)}</td></tr>`;
    }).join("");
    $doc.innerHTML = head("최근 변경", btn(`${GH}/commits/${C.branch}`, "GitHub에서 전체 보기", true)) +
      (rows ? `<div class="tablewrap"><table class="recent"><tr><th>문서</th><th>편집자</th><th>시간</th></tr>${rows}</table></div>`
        : `<p class="hint">기록이 아직 없어요. (편집 후 1~2분 뒤에 반영돼요)</p>`);
  }

  async function showAll() {
    setTitle("모든 문서");
    const idx = await loadIndex(true);
    const titles = idx.docs.map((d) => d.t).sort(ko);
    $doc.innerHTML = head(`모든 문서 (${titles.length}개)`) + listHtml(titles);
  }

  async function showRandom() {
    const idx = await loadIndex();
    const docs = idx.docs.filter((d) => !d.t.startsWith("분류:"));
    if (!docs.length) return go(C.frontPage);
    location.replace(docLink(docs[Math.floor(Math.random() * docs.length)].t));
  }

  async function showBacklinks(title) {
    setTitle(title + " (역링크)");
    const idx = await loadIndex();
    const needle = title.toLowerCase();
    const hits = idx.docs.filter((d) => {
      let found = false;
      (d.c || "").replace(/\[\[([^\]|#]+)/g, (_, t) => { if (t.trim().replace(/^:/, "").toLowerCase() === needle) found = true; });
      return found && d.t !== title;
    }).map((d) => d.t).sort(ko);
    $doc.innerHTML = head(title + " (역링크)", btn(docLink(title), "문서로")) +
      `<p class="hint">'${esc(title)}' 문서를 링크하고 있는 문서들이에요.</p>` + listHtml(hits);
  }

  function searchResultsHtml(q, idx, compact) {
    const n = q.toLowerCase();
    const byTitle = idx.docs.filter((d) => d.t.toLowerCase().includes(n)).map((d) => d.t);
    const byBody = idx.docs.filter((d) => !byTitle.includes(d.t) && (d.c || "").toLowerCase().includes(n)).map((d) => d.t);
    if (compact && !byTitle.length && !byBody.length) return "";
    return `<h2 class="wh">'${esc(q)}' 검색 결과</h2>` +
      (byTitle.length ? `<h3>제목에 들어간 문서</h3>${listHtml(byTitle.sort(ko))}` : "") +
      (byBody.length ? `<h3>내용에 들어간 문서</h3>${listHtml(byBody.sort(ko))}` : "") +
      (!byTitle.length && !byBody.length ? `<p class="hint">찾는 문서가 없어요.</p>` : "");
  }

  async function showSearch(q) {
    setTitle("검색: " + q);
    const idx = await loadIndex();
    const exact = idx.byTitle.has(q);
    $doc.innerHTML = head("검색") +
      (exact ? "" : `<p>'<b>${esc(q)}</b>' 문서가 없어요. ${btn(newUrl(q), "새로 만들기", true)}</p>`) +
      searchResultsHtml(q, idx, false);
  }

  // ---------- 라우터 ----------
  function go(title) { location.hash = docLink(title); }

  function route() {
    const h = decodeURIComponent(location.hash.replace(/^#/, ""));
    let m;
    window.scrollTo(0, 0);
    if (!h || h === "/") return showDoc(C.frontPage);
    if ((m = h.match(/^\/w\/(.+)$/))) return showDoc(m[1]);
    if (h === "/recent") return showRecent();
    if (h === "/all") return showAll();
    if (h === "/random") return showRandom();
    if ((m = h.match(/^\/backlinks\/(.+)$/))) return showBacklinks(m[1]);
    if ((m = h.match(/^\/search\/(.*)$/))) return showSearch(m[1]);
    return showDoc(C.frontPage);
  }
  window.addEventListener("hashchange", route);

  // 문서 안 이동(목차, 각주)
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a.anc");
    if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.dataset.to);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("flash");
      setTimeout(() => el.classList.remove("flash"), 1200);
    }
  });

  // 사진이 아직 없으면 이름이 적힌 기본 그림으로 바꾸기
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains("wimg") || img.dataset.fallback) return;
    img.dataset.fallback = "1";
    const name = (img.alt || "?").slice(0, 6);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#d9f2ef"/>` +
      `<circle cx="100" cy="78" r="38" fill="#9fd9d2"/><rect x="40" y="128" width="120" height="70" rx="35" fill="#9fd9d2"/>` +
      `<text x="100" y="190" font-size="22" text-anchor="middle" fill="#00796b" font-family="sans-serif">${esc(name)}</text></svg>`;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }, true);

  // ---------- 검색창 ----------
  const $q = document.getElementById("q");
  const $sg = document.getElementById("suggest");
  let sel = -1;
  function suggest() {
    const v = $q.value.trim().toLowerCase();
    if (!v || !INDEX) { $sg.hidden = true; return; }
    const list = INDEX.docs.map((d) => d.t)
      .filter((t) => t.toLowerCase().includes(v))
      .sort((a, b) => (a.toLowerCase().startsWith(v) ? 0 : 1) - (b.toLowerCase().startsWith(v) ? 0 : 1) || ko(a, b))
      .slice(0, 8);
    sel = -1;
    $sg.innerHTML = list.map((t) => `<li><a href="${docLink(t)}">${esc(t)}</a></li>`).join("");
    $sg.hidden = !list.length;
  }
  $q.addEventListener("input", () => { loadIndex().then(suggest); });
  $q.addEventListener("keydown", (e) => {
    const items = [...$sg.querySelectorAll("a")];
    if (!items.length || $sg.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items.forEach((a, i) => a.classList.toggle("on", i === sel));
    }
  });
  $q.addEventListener("blur", () => setTimeout(() => ($sg.hidden = true), 150));
  $sg.addEventListener("click", () => { $sg.hidden = true; $q.value = ""; });
  document.getElementById("search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const items = [...$sg.querySelectorAll("a")];
    if (sel >= 0 && items[sel] && !$sg.hidden) { location.hash = items[sel].getAttribute("href"); }
    else {
      const v = $q.value.trim();
      if (!v) return;
      const idx = await loadIndex();
      location.hash = idx.byTitle.has(v) ? docLink(v) : "#/search/" + encodeURIComponent(v);
    }
    $sg.hidden = true; $q.value = ""; $q.blur();
  });

  loadIndex().then(route);
})();
