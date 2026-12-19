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
  const editorLink = (t) => "#/edit/" + encodeURIComponent(t);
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

  // 저장 서버(Worker)로 문서 원본 읽기: GitHub 비로그인 호출 제한(시간당 60회)을 피함
  // 결과: {exists:false} | {exists:true, sha, content} | null(서버 없음/실패)
  async function workerDoc(title) {
    if (!/^https:\/\//.test(C.editApi || "")) return null;
    try {
      const r = await fetch(C.editApi.replace(/\/$/, "") + "/doc?title=" + encodeURIComponent(title), { cache: "no-store" });
      if (!r.ok) return null;
      const j = await r.json();
      if (j.exists === false) return { exists: false };
      if (j.exists === true && typeof j.content === "string" && /^[0-9a-f]{40}$/i.test(j.sha)) return j;
    } catch (e) { /* 아래 방법으로 */ }
    return null;
  }

  // 문서 내용: 저장 서버 → GitHub API(바로 반영) → 실패하면 사이트에 올라간 파일
  async function loadDoc(title) {
    const w = await workerDoc(title);
    if (w) return w.exists ? w.content : null;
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
        `<p>${btn(editorLink(title), "✏️ 새 문서 만들기")}</p>` +
        `<p class="hint">문서 편집기에서 작성하고 저장할 수 있어요.</p></div>` +
        searchResultsHtml(title, idx, true);
      return;
    }

    const res = parse(src || "", { link: docLink, exists, noAutoToc: title === C.frontPage });
    const meta = idx.byTitle.get(title);
    const sub = meta && meta.m ? `최근 수정 시각: ${fmtTime(meta.m)}${meta.a ? " · " + esc(meta.a) : ""}` : "";
    const buttons =
      btn(editorLink(title), src != null ? "편집" : "만들기") +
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
    // 사진을 바꿔도 예전 사진이 남지 않게, 사이트가 새로 올라갈 때마다 주소를 바꿔서 불러오기
    if (idx.built) $doc.querySelectorAll('img.wimg[src^="files/"]').forEach((img) => {
      img.src = img.getAttribute("src") + "?v=" + encodeURIComponent(idx.built);
    });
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
      (exact ? "" : `<p>'<b>${esc(q)}</b>' 문서가 없어요. ${btn(editorLink(q), "새로 만들기")}</p>`) +
      searchResultsHtml(q, idx, false);
  }

  // ---------- 위키 내 편집 ----------
  let editDraft = null;
  const validTitle = (t) => typeof t === "string" && t === t.trim() &&
    t.length > 0 && t.length <= 160 && !/[\\\u0000-\u001f\u007f#?]/.test(t) &&
    t.split("/").every(p => p && p === p.trim() && p !== "." && p !== ".." && !p.startsWith("."));

  const uploadedPreview = new Map(); // 방금 올린 사진: 사이트에 반영되기 전 미리보기용

  // 긴 쪽 1600px까지 줄이고 JPG로 (움직이는 GIF와 작은 사진은 그대로)
  async function shrinkImage(file) {
    if (!/^image\//.test(file.type)) throw new Error("사진 파일만 올릴 수 있어요.");
    if (file.type === "image/gif" || (file.size <= 700 * 1024 && /jpeg|png|webp/.test(file.type))) {
      if (file.size > 3 * 1024 * 1024) throw new Error("사진이 너무 커요. 3MB 이하로 올려 주세요.");
      return file;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("이 사진은 열 수 없어요. JPG나 PNG로 올려 주세요.")); i.src = url; });
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
      if (!blob) throw new Error("사진을 변환하지 못했어요.");
      if (blob.size > 3 * 1024 * 1024) throw new Error("사진이 너무 커요. 3MB 이하로 올려 주세요.");
      return blob;
    } finally { URL.revokeObjectURL(url); }
  }
  const blobToBase64 = (blob) => new Promise((ok, bad) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(",")[1]);
    fr.onerror = () => bad(new Error("사진을 읽지 못했어요."));
    fr.readAsDataURL(blob);
  });

  async function showEditor(title) {
    title = title.replace(/\s+/g, " ").trim();
    setTitle(title + " 편집");
    if (!validTitle(title)) {
      $doc.innerHTML = head("편집할 수 없는 문서", btn(docLink(C.frontPage), "돌아가기"));
      return;
    }
    const routeHash = location.hash;
    $doc.innerHTML = '<p class="loading">편집할 문서를 불러오는 중…</p>';
    let original, sha, exists;
    try {
      const w = await workerDoc(title);
      if (w && !w.exists) { original = template(title); sha = null; exists = false; }
      else if (w) { original = w.content; sha = w.sha; exists = true; }
      else {
      const r = await fetch(`${API}/contents/${encPath(pathOf(title))}?ref=${encodeURIComponent(C.branch)}`, {
        headers: { Accept: "application/vnd.github+json" }, cache: "no-store"
      });
      if (r.status === 404) { original = template(title); sha = null; exists = false; }
      else if (!r.ok) throw new Error("문서 원본을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
      else {
        const file = await r.json();
        if (file.type !== "file" || file.encoding !== "base64" || !/^[0-9a-f]{40}$/i.test(file.sha)) throw new Error("지원하지 않는 문서 형식이에요.");
        original = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(file.content.replace(/\s/g, "")), c => c.charCodeAt(0)));
        sha = file.sha; exists = true;
      }
      }
    } catch (err) {
      if (location.hash !== routeHash) return;
      $doc.innerHTML = head(title + " 편집", btn(docLink(title), "돌아가기")) +
        '<p class="editor-status" role="alert">' + esc(err.message) + '</p><p>' +
        btn(editUrl(title), "GitHub에서 편집", true) + '</p>';
      return;
    }
    if (location.hash !== routeHash) return;
    if (editDraft && editDraft.title === title && editDraft.sha === sha) original = editDraft.original;
    else editDraft = { title, sha, original, content: original, dirty: false, hash: routeHash };
    const draft = editDraft;
    const canSave = /^https:\/\//.test(C.editApi || "");
    $doc.innerHTML = head(title + (exists ? " 편집" : " 만들기"), btn(docLink(title), "문서로") +
      btn(exists ? editUrl(title) : newUrl(title), "GitHub에서 편집", true)) +
      '<form class="wiki-editor" id="wiki-editor">' +
      (!canSave ? '<p class="editor-notice">편집 API가 아직 연결되지 않았어요. 미리보기는 사용할 수 있고, 실제 저장은 GitHub에서 해주세요.</p>' : '') +
      '<div class="editor-toolbar"><button type="button" data-insert="bold">굵게</button><button type="button" data-insert="link">링크</button><button type="button" data-insert="heading">제목</button><button type="button" data-insert="note">각주</button><button type="button" id="wiki-photo-btn"' + (canSave ? '' : ' disabled') + '>📷 사진</button><input type="file" id="wiki-photo" accept="image/*" hidden><a href="' + docLink("위키 문법 도움말") + '" target="_blank" rel="noopener">문법 도움말 ↗</a></div>' +
      '<p id="wiki-photo-status" class="editor-status" role="status" aria-live="polite"></p>' +
      '<label for="wiki-source">문서 내용</label><textarea id="wiki-source" spellcheck="false" rows="18" required></textarea>' +
      '<div class="editor-fields"><label>편집자 이름<input id="wiki-author" maxlength="30" placeholder="닉네임 (기록용)" required></label>' +
      '<label>수정 요약<input id="wiki-summary" maxlength="100" placeholder="변경 내용"></label></div>' +
      '<label>공용 비밀번호<input id="wiki-password" type="password" autocomplete="off" maxlength="256" required' + (canSave ? '' : ' disabled') + '></label>' +
      '<div class="editor-actions"><button type="button" id="wiki-preview-btn">미리보기</button><button type="button" id="wiki-cancel">취소</button><button type="submit" class="editor-save"' + (canSave ? '' : ' disabled') + '>저장하기</button></div>' +
      '<p id="wiki-status" class="editor-status" role="status" aria-live="polite"></p></form><section id="wiki-preview" class="editor-preview" hidden><h2>미리보기</h2><div class="content"></div></section>';
    const form = document.getElementById("wiki-editor");
    const field = document.getElementById("wiki-source");
    const status = document.getElementById("wiki-status");
    const preview = document.getElementById("wiki-preview");
    field.value = draft.content;
    field.addEventListener("input", () => { draft.content = field.value; draft.dirty = draft.content !== draft.original; });
    const wrappers = { bold: ["'''", "'''", "굵은 글씨"], link: ["[[", "]]", "문서 이름"], heading: ["\n== ", " ==\n", "제목"], note: ["[* ", "]", "각주"] };
    form.querySelectorAll("[data-insert]").forEach(b => b.addEventListener("click", () => {
      const [before, after, fallback] = wrappers[b.dataset.insert];
      const selected = field.value.slice(field.selectionStart, field.selectionEnd);
      field.setRangeText(before + (selected || fallback) + after, field.selectionStart, field.selectionEnd, "end");
      field.dispatchEvent(new Event("input")); field.focus();
    }));
    // 사진 올리기: 크기를 줄여서 저장 서버로 보내고, 커서 자리에 사진 문법 넣기
    const photoBtn = document.getElementById("wiki-photo-btn");
    const photoInput = document.getElementById("wiki-photo");
    const photoStatus = document.getElementById("wiki-photo-status");
    const say = (msg) => { photoStatus.textContent = msg; status.textContent = msg; };
    photoBtn.addEventListener("click", () => {
      const authorEl = document.getElementById("wiki-author");
      const passEl = document.getElementById("wiki-password");
      if (!authorEl.value.trim() || !passEl.value) {
        say("사진을 올리려면 아래 칸에 편집자 이름과 공용 비밀번호를 먼저 써 주세요. 쓰고 나서 📷 사진을 다시 누르면 돼요.");
        const el = !authorEl.value.trim() ? authorEl : passEl;
        el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true });
        el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200);
        return;
      }
      photoStatus.textContent = "";
      photoInput.click();
    });
    photoInput.addEventListener("change", async () => {
      const file = photoInput.files && photoInput.files[0];
      photoInput.value = "";
      if (!file) return;
      const author = document.getElementById("wiki-author").value.trim();
      const pass = document.getElementById("wiki-password").value;
      const at = [field.selectionStart, field.selectionEnd];
      photoBtn.disabled = true; say("사진 올리는 중…");
      try {
        const blob = await shrinkImage(file);
        const data = await blobToBase64(blob);
        const r = await fetch(C.editApi.replace(/\/$/, "") + "/upload", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: pass, author, data }),
        });
        const result = await r.json().catch(() => ({}));
        if (!r.ok || !result.ok || !result.name) throw new Error(result.error || "사진을 올리지 못했어요.");
        uploadedPreview.set(result.name, URL.createObjectURL(blob));
        field.setRangeText("[[파일:" + result.name + "|width=300]]", at[0], at[1], "end");
        field.dispatchEvent(new Event("input")); field.focus();
        say("사진을 올렸어요! 저장하기를 눌러야 문서에 들어가요. (사진 크기는 width=300 숫자로 바꿀 수 있어요)");
      } catch (err) {
        say(err.message === "Failed to fetch" ? "저장 서버에 연결할 수 없어요. 잠시 뒤 다시 해 주세요." : err.message);
      } finally { photoBtn.disabled = false; }
    });
    document.getElementById("wiki-preview-btn").addEventListener("click", async () => {
      try {
        const idx = await loadIndex();
        if (location.hash !== routeHash) return;
        const res = parse(field.value, { link: docLink, exists: t => idx.offline ? null : idx.byTitle.has(t) || t === title });
        preview.querySelector(".content").innerHTML = res.html;
        preview.querySelectorAll('img.wimg[src^="files/"]').forEach((img) => {
          const name = decodeURIComponent(img.getAttribute("src").slice(6));
          if (uploadedPreview.has(name)) img.src = uploadedPreview.get(name);
        });
        preview.hidden = false; preview.scrollIntoView({ behavior: "smooth" });
      } catch { status.textContent = "미리보기를 만들 수 없어요. 문법을 확인해 주세요."; }
    });
    // Do not let a preview link navigate away from the draft.
    preview.addEventListener("click", e => { if (e.target.closest("a:not(.anc)")) e.preventDefault(); });
    document.getElementById("wiki-cancel").addEventListener("click", () => {
      if (draft.dirty && !window.confirm("수정한 내용을 버릴까요?")) return;
      editDraft = null; go(title);
    });
    let saving = false;
    form.addEventListener("submit", async e => {
      e.preventDefault();
      if (!canSave || saving) return;
      if (exists && field.value === draft.original) { status.textContent = "변경한 내용이 없어요."; return; }
      if (new TextEncoder().encode(field.value).length > 128 * 1024) { status.textContent = "문서는 128KB까지 저장할 수 있어요."; return; }
      const pass = document.getElementById("wiki-password");
      const submit = form.querySelector('[type="submit"]');
      saving = true; submit.disabled = true; status.textContent = "저장하는 중…";
      const payload = { title, sha, content: field.value, author: document.getElementById("wiki-author").value.trim(),
        summary: document.getElementById("wiki-summary").value.trim(), password: pass.value };
      pass.value = "";
      try {
        const r = await fetch(C.editApi.replace(/\/$/, "") + "/save", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
        });
        const result = await r.json();
        if (!r.ok) throw new Error(result.error || "저장에 실패했어요.");
        if (!result.ok || !result.commit) throw new Error("저장 결과를 확인하지 못했어요. 문서 이력을 확인해 주세요.");
        editDraft = null; indexAt = 0;
        if (location.hash === routeHash) go(title);
      } catch (err) {
        status.textContent = err.message === "Failed to fetch" ? "저장 서버에 연결할 수 없어요. 문서 이력을 확인하고 다시 시도해 주세요." : err.message;
      } finally { payload.password = ""; saving = false; submit.disabled = false; }
    });
  }

  window.addEventListener("beforeunload", e => {
    if (editDraft?.dirty) { e.preventDefault(); e.returnValue = ""; }
  });

  // ---------- 라우터 ----------
  function go(title) { location.hash = docLink(title); }

  function route() {
    if (editDraft?.dirty && location.hash !== editDraft.hash) {
      if (!window.confirm("수정한 내용을 버리고 이동할까요?")) { location.hash = editDraft.hash; return; }
      editDraft = null;
    }
    let h;
    try { h = decodeURIComponent(location.hash.replace(/^#/, "")); }
    catch { return showDoc(C.frontPage); }
    let m;
    if ((m = h.match(/^\/edit\/(.+)$/))) { window.scrollTo(0, 0); return showEditor(m[1]); }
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
    // 방금 올린 사진은 사이트 반영 전(1~2분)이라 GitHub 원본 주소로 먼저 불러보기
    const rel = (img.getAttribute("src") || "").split("?")[0];
    if (rel.startsWith("files/") && !img.dataset.raw) {
      img.dataset.raw = "1";
      img.src = `https://raw.githubusercontent.com/${C.owner}/${C.repo}/${C.branch}/${rel}`;
      return;
    }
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
