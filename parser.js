// 나무위키 문법(일부)을 HTML로 바꿔주는 파서
// 지원: == 제목 ==, '''굵게''', ''기울임'', __밑줄__, ~~취소~~, --취소--, ^^위첨자^^, ,,아래첨자,,
//       [[문서]], [[문서|보이는 글자]], [[https://주소|글자]], [[분류:이름]], [[파일:이미지주소|width=200]]
//       [* 각주], [각주], [목차], [br], [age(2005-03-01)], [dday(2027-01-01)], [youtube(영상ID)]
//       * 목록, 1. 번호 목록, > 인용, ----, || 표 ||, {{{코드}}}, {{{+2 큰 글씨}}}, {{{#red 색 글씨}}},
//       {{{#!folding 제목 ... }}}, {{{#!wiki ... }}}
(function () {
  "use strict";

  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[a-zA-Z]{3,20})$/;
  const PH = (ctx, html) => { ctx.ph.push(html); return "\u0001" + (ctx.ph.length - 1) + "\u0001"; };
  const restore = (ctx, s) => {
    for (let k = 0; k < 20 && /\u0001\d+\u0001/.test(s); k++) s = s.replace(/\u0001(\d+)\u0001/g, (_, n) => ctx.ph[+n]);
    return s;
  };

  // {{{ ... }}} 블록을 짝 맞춰서 떼어내기 (중첩 지원)
  function extractBraces(src, ctx) {
    let out = "", i = 0;
    while (i < src.length) {
      const start = src.indexOf("{{{", i);
      if (start < 0) { out += src.slice(i); break; }
      out += src.slice(i, start);
      let depth = 0, j = start, end = -1;
      while (j < src.length) {
        if (src.startsWith("{{{", j)) { depth++; j += 3; }
        else if (src.startsWith("}}}", j)) { depth--; j += 3; if (depth === 0) { end = j; break; } }
        else j++;
      }
      if (end < 0) { out += src.slice(start); break; }
      ctx.codes.push(src.slice(start + 3, end - 3));
      out += "\u0000" + (ctx.codes.length - 1) + "\u0000";
      i = end;
    }
    return out;
  }

  function braceHtml(c, ctx, opts) {
    let m;
    if ((m = c.match(/^#!folding[ \t]*([^\n]*)\n([\s\S]*)$/)))
      return '<details class="fold"><summary>' + (inline(m[1].trim(), ctx, opts) || "[ 펼치기 · 접기 ]") +
        "</summary>" + blocks(m[2], ctx, opts) + "</details>";
    if ((m = c.match(/^#!wiki[^\n]*\n([\s\S]*)$/)))
      return '<div class="wikibox">' + blocks(m[1], ctx, opts) + "</div>";
    if ((m = c.match(/^#!(?:html|syntax[^\n]*)\n?([\s\S]*)$/)))
      return "<pre>" + esc(m[1]) + "</pre>";
    if ((m = c.match(/^\+([1-5])\s([\s\S]*)$/)))
      return '<span class="big' + m[1] + '">' + inline(m[2], ctx, opts) + "</span>";
    if ((m = c.match(/^-([1-5])\s([\s\S]*)$/)))
      return '<span class="small' + m[1] + '">' + inline(m[2], ctx, opts) + "</span>";
    if ((m = c.match(/^(#[0-9a-zA-Z]+)(?:,#[0-9a-zA-Z]+)?\s([\s\S]*)$/)) && COLOR_RE.test(m[1])) {
      const col = /^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$/.test(m[1]) ? m[1] : m[1].slice(1);
      return '<span style="color:' + col + '">' + inline(m[2], ctx, opts) + "</span>";
    }
    if (c.includes("\n")) return "<pre>" + esc(c.replace(/^\n/, "").replace(/\n$/, "")) + "</pre>";
    return "<code>" + esc(c) + "</code>";
  }

  function linkHtml(inner, ctx, opts) {
    let target = inner, label = null;
    const bar = inner.indexOf("|");
    if (bar >= 0) { target = inner.slice(0, bar); label = inner.slice(bar + 1); }
    target = target.trim();

    if (/^분류:/.test(target)) {
      const cat = target.replace(/^분류:\s*/, "").trim();
      if (cat && !ctx.cats.includes(cat)) ctx.cats.push(cat);
      return "";
    }
    if (/^(파일|이미지):/.test(target)) {
      const name = target.replace(/^(파일|이미지):\s*/, "");
      let src;
      if (/^https?:\/\//i.test(name)) src = name;
      else src = "files/" + name.split("/").map(encodeURIComponent).join("/");
      let style = "";
      const w = (label || "").match(/width=(\d+)(%|px)?/);
      if (w) style = ' style="width:' + w[1] + (w[2] || "px") + '"';
      const alt = name.replace(/^.*\//, "").replace(/\.[a-z0-9]+$/i, "");
      let img = '<img class="wimg" src="' + esc(src) + '" alt="' + esc(alt) + '"' + style + ' loading="lazy">';
      const ln = (label || "").match(/link=([^&|]+)/);
      if (ln) {
        const to = ln[1].trim();
        img = /^https?:\/\//i.test(to)
          ? '<a href="' + esc(to) + '" target="_blank" rel="noopener">' + img + "</a>"
          : '<a href="' + esc(opts.link(to)) + '" title="' + esc(to) + '">' + img + "</a>";
      }
      return img;
    }
    if (/^https?:\/\//i.test(target)) {
      return '<a class="ext" href="' + esc(target) + '" target="_blank" rel="noopener">' +
        (label != null ? inline(label, ctx, opts) : esc(target)) + "</a>";
    }
    if (target.startsWith("#")) {
      return '<a class="anc" href="#" data-to="' + esc(target.slice(1)) + '">' +
        (label != null ? inline(label, ctx, opts) : esc(target)) + "</a>";
    }
    let title = target.replace(/#.*$/, "").replace(/\s+/g, " ").trim();
    if (title.startsWith(":")) title = title.slice(1); // [[:분류:xx]] 처럼 쓰는 경우
    if (!title) return esc(inner);
    const exists = opts.exists ? opts.exists(title) : null;
    if (!ctx.links.includes(title)) ctx.links.push(title);
    return '<a class="wl' + (exists === false ? " missing" : "") + '" href="' + esc(opts.link(title)) +
      '" title="' + esc(title) + '">' + (label != null ? inline(label, ctx, opts) : esc(target)) + "</a>";
  }

  function macro(name, arg) {
    const n = name.toLowerCase();
    if (n === "br") return "<br>";
    if (n === "age" && arg) {
      const d = new Date(arg.trim()); if (isNaN(d)) return esc(arg);
      const now = new Date(); let a = now.getFullYear() - d.getFullYear();
      if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
      return String(a);
    }
    if (n === "dday" && arg) {
      const d = new Date(arg.trim()); if (isNaN(d)) return esc(arg);
      const t = new Date(); t.setHours(0, 0, 0, 0); d.setHours(0, 0, 0, 0);
      const diff = Math.round((t - d) / 86400000);
      return diff === 0 ? "D-Day" : diff < 0 ? "D" + diff : "D+" + diff;
    }
    if (n === "youtube" && arg) {
      // 영상 ID 또는 유튜브 주소(watch?v=, youtu.be/, shorts/, live/) 모두 받기
      let id = arg.split(",")[0].trim();
      const um = id.match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{6,20})/);
      if (um) id = um[1];
      if (!/^[\w-]{6,20}$/.test(id)) return "";
      return '<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/' + id +
        '" allowfullscreen loading="lazy" title="YouTube"></iframe></div>';
    }
    if (n === "clearfix") return "";
    return null;
  }

  function inline(s, ctx, opts) {
    // {{{ }}} 자리표시 (안쪽에 또 있는 것까지)
    if (s.includes("{{{")) s = extractBraces(s, ctx);
    s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => PH(ctx, braceHtml(ctx.codes[+n], ctx, opts)));
    // 각주 [* 내용] / [*이름 내용]
    s = s.replace(/\[\*([^\s\]]*)[ \t]?((?:\[\[[^\]]*\]\]|[^\]])*)\]/g, (_, name, body) => {
      const num = ++ctx.noteCount;
      const label = name || String(num);
      ctx.notes.push({ id: num, label, html: inline(body, ctx, opts) });
      return PH(ctx, '<sup class="fnref"><a class="anc" href="#" id="rfn-' + num + '" data-to="fn-' + num +
        '" title="' + esc(body.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1")) + '">[' + esc(label) + "]</a></sup>");
    });
    // 링크
    s = s.replace(/\[\[((?:[^\]]|\](?!\]))+)\]\]/g, (_, inner) => PH(ctx, linkHtml(inner, ctx, opts)));
    // 매크로
    s = s.replace(/\[(목차|tableofcontents)\]/gi, () => { ctx.hasToc = true; return "\u0002TOC\u0002"; });
    s = s.replace(/\[(각주|footnote)\]/gi, () => "\u0002FN\u0002");
    s = s.replace(/\[([a-zA-Z]+)(?:\(([^)]*)\))?\]/g, (all, name, arg) => {
      const r = macro(name, arg); return r == null ? all : PH(ctx, r);
    });
    // 나머지 글자 이스케이프 후 꾸밈 문법
    s = esc(s)
      .replace(/'''(.+?)'''/g, "<b>$1</b>")
      .replace(/''(.+?)''/g, "<i>$1</i>")
      .replace(/~~(.+?)~~/g, "<del>$1</del>")
      .replace(/--(\S(?:.*?\S)?)--/g, "<del>$1</del>")
      .replace(/__(.+?)__/g, "<u>$1</u>")
      .replace(/\^\^(.+?)\^\^/g, "<sup>$1</sup>")
      .replace(/,,(.+?),,/g, "<sub>$1</sub>");
    return restore(ctx, s);
  }

  function renderList(items, ctx, opts) {
    let html = "";
    const stack = [];
    for (const it of items) {
      while (stack.length && stack[stack.length - 1].ind > it.ind) html += "</li></" + stack.pop().tag + ">";
      const top = stack[stack.length - 1];
      if (!top || it.ind > top.ind) { html += "<" + it.tag + ">"; stack.push({ ind: it.ind, tag: it.tag }); }
      else html += "</li>";
      html += "<li>" + inline(it.text, ctx, opts);
    }
    while (stack.length) html += "</li></" + stack.pop().tag + ">";
    return html;
  }

  function renderTable(rows, ctx, opts) {
    let html = "", tclass = "";
    for (const line of rows) {
      let body = line.trim().slice(2);
      if (body.endsWith("||")) body = body.slice(0, -2);
      const parts = body.split("||");
      html += "<tr>";
      let span = 1;
      for (let p of parts) {
        if (p === "") { span++; continue; }
        let attrs = "", style = "", rowspan = 0, m;
        while ((m = p.match(/^\s*<([^<>]*)>/))) {
          const a = m[1].trim();
          let mm;
          if ((mm = a.match(/^table\s*class=([a-z0-9-]+)$/i))) tclass = " " + mm[1];
          else if ((mm = a.match(/^-(\d+)$/))) span = +mm[1];
          else if ((mm = a.match(/^[|^v]?\|(\d+)$/))) rowspan = +mm[1];
          else if (a === "(") style += "text-align:left;";
          else if (a === ":") style += "text-align:center;";
          else if (a === ")") style += "text-align:right;";
          else if ((mm = a.match(/^(?:bgcolor=)?(#[0-9a-zA-Z]+)(?:,#[0-9a-zA-Z]+)?$/)) && COLOR_RE.test(mm[1]))
            style += "background:" + (/^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$/.test(mm[1]) ? mm[1] : mm[1].slice(1)) + ";";
          p = p.slice(m[0].length);
        }
        if (span > 1) attrs += ' colspan="' + span + '"';
        if (rowspan > 1) attrs += ' rowspan="' + rowspan + '"';
        if (style) attrs += ' style="' + style + '"';
        html += "<td" + attrs + ">" + inline(p.trim(), ctx, opts) + "</td>";
        span = 1;
      }
      html += "</tr>";
    }
    return '<div class="tablewrap' + (tclass.toLowerCase() === ' infobox' ? ' profilebox' : '') + '"><table class="wtable' + tclass + '">' + html + "</table></div>";
  }

  function blocks(src, ctx, opts) {
    src = extractBraces(src, ctx);
    const lines = src.split("\n");
    const out = [];
    let para = [];
    const flush = () => {
      if (para.length) {
        // 맨 앞/뒤 빈 줄은 빼기
        while (para.length && para[0].trim() === "") para.shift();
        while (para.length && para[para.length - 1].trim() === "") para.pop();
        const body = para.map((l) => inline(l.trim(), ctx, opts)).filter((h, k, a) => h !== "" || (k > 0 && k < a.length - 1)).join("<br>");
        if (body.trim()) out.push('<div class="p">' + body + "</div>");
        para = [];
      }
    };
    const LIST_RE = /^(\s*)(\*|1\.|a\.|A\.|i\.|I\.)\s?(.*)$/;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m;
      if ((m = line.match(/^(={1,6})(#?)\s+(.+?)\s+\2\1\s*$/))) {
        flush();
        const level = m[1].length;
        const idx = ctx.heads.length;
        ctx.heads.push({ level, text: m[3] });
        out.push("\u0002H" + idx + "\u0002");
        continue;
      }
      if (/^-{4,9}\s*$/.test(line)) { flush(); out.push("<hr>"); continue; }
      if (/^\s*\u0000\d+\u0000\s*$/.test(line)) {
        const n = +line.trim().slice(1, -1);
        if (ctx.codes[n].includes("\n")) { flush(); out.push(braceHtml(ctx.codes[n], ctx, opts)); continue; }
      }
      if ((m = line.match(LIST_RE)) && (m[2] === "*" ? /^\s*\*\s/.test(line) : m[1].length > 0)) {
        flush();
        const items = [];
        while (i < lines.length) {
          const l = lines[i];
          const mm = l.match(LIST_RE);
          if (mm && (mm[2] === "*" ? /^\s*\*\s/.test(l) : mm[1].length > 0)) {
            items.push({ ind: mm[1].length, tag: mm[2] === "*" ? "ul" : "ol", text: mm[3] });
            i++;
          } else if (items.length && /^\s+\S/.test(l) && !/^\s*\|\|/.test(l)) {
            items[items.length - 1].text += "[br]" + l.trim();
            i++;
          } else break;
        }
        i--;
        out.push(renderList(items, ctx, opts));
        continue;
      }
      if (/^\s*>/.test(line)) {
        flush();
        const q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
        i--;
        out.push("<blockquote>" + blocks(q.join("\n"), ctx, opts) + "</blockquote>");
        continue;
      }
      if (/^\s*\|\|/.test(line)) {
        flush();
        const rows = [];
        while (i < lines.length && /^\s*\|\|/.test(lines[i])) { rows.push(lines[i]); i++; }
        i--;
        out.push(renderTable(rows, ctx, opts));
        continue;
      }
      if (line.trim() === "") { flush(); continue; }
      para.push(line);
    }
    flush();
    return out.join("\n");
  }

  function parse(src, opts) {
    opts = opts || {};
    if (!opts.link) opts.link = (t) => "#/w/" + encodeURIComponent(t);
    const ctx = { ph: [], codes: [], notes: [], noteCount: 0, cats: [], links: [], heads: [], hasToc: false };
    let html = blocks(String(src || "").replace(/\r\n?/g, "\n"), ctx, opts);

    // 제목 번호 매기기 (1. / 1.1. ...)
    const base = ctx.heads.length ? Math.min(...ctx.heads.map((h) => h.level)) : 1;
    const counters = [];
    const toc = [];
    ctx.heads.forEach((h, idx) => {
      const depth = h.level - base; // 0부터
      counters.length = depth + 1;
      for (let d = 0; d < depth; d++) if (!counters[d]) counters[d] = 1;
      counters[depth] = (counters[depth] || 0) + 1;
      const num = counters.join(".");
      const id = "s-" + num;
      const tag = "h" + Math.min(depth + 2, 6);
      toc.push('<li class="toc' + depth + '"><a class="anc" href="#" data-to="' + id + '">' + num + ". " + esc(h.text) + "</a></li>");
      html = html.replace("\u0002H" + idx + "\u0002",
        (idx === 0 ? "\u0002FIRSTH\u0002" : "") +
        "<" + tag + ' class="wh" id="' + id + '"><a class="anc num" href="#" data-to="' + id + '">' + num +
        ".</a> " + inline(h.text, ctx, opts) + "</" + tag + ">");
    });
    const tocHtml = toc.length ? '<details class="toc" open><summary class="toc-title">목차</summary><ul>' + toc.join("") + "</ul></details>" : "";
    if (ctx.hasToc) {
      html = html.replace("\u0002TOC\u0002", tocHtml).replace(/\u0002TOC\u0002/g, "").replace("\u0002FIRSTH\u0002", "");
    } else {
      html = html.replace("\u0002FIRSTH\u0002", !opts.noAutoToc && toc.length >= 2 ? tocHtml : "");
    }

    // 각주
    const fnHtml = ctx.notes.length
      ? '<div class="footnotes">' + ctx.notes.map((n) =>
          '<div class="fn" id="fn-' + n.id + '"><a class="anc" href="#" data-to="rfn-' + n.id + '">[' + esc(n.label) +
          "]</a> " + n.html + "</div>").join("") + "</div>"
      : "";
    if (html.includes("\u0002FN\u0002")) html = html.replace("\u0002FN\u0002", fnHtml).replace(/\u0002FN\u0002/g, "");
    else html += fnHtml;

    return { html, categories: ctx.cats, links: ctx.links };
  }

  const api = { parse, esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.WikiParser = api;
})();
