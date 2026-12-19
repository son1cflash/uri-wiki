// Only text documents under w/ can be written. Never send repo credentials to a browser.
const MAX_DOC = 128 * 1024;
const MAX_BODY = 256 * 1024;
const enc = new TextEncoder();
export function validTitle(t) {
  return typeof t === "string" && t === t.trim() && t.length > 0 && t.length <= 160 &&
    !/[\\\u0000-\u001f\u007f#?]/.test(t) && t.split("/").every(p => p && p === p.trim() && p !== "." && p !== ".." && !p.startsWith("."));
}
function safeText(value, max) {
  return typeof value === "string" && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
}
async function constantEqual(a,b) {
  const [x,y] = await Promise.all([a,b].map(s => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0; for (let i=0;i<u.length;i++) diff |= u[i] ^ v[i]; return diff === 0;
}
async function readBody(req) {
  if (Number(req.headers.get("Content-Length") || 0) > MAX_BODY) throw new Error("large");
  const reader = req.body?.getReader();
  if (!reader) throw new Error("missing");
  const pieces=[]; let n=0;
  for (;;) { const {value,done}=await reader.read(); if(done) break; n+=value.length;
    if(n>MAX_BODY) { await reader.cancel(); throw new Error("large"); } pieces.push(value); }
  const buffer=new Uint8Array(n); let i=0; for(const p of pieces){buffer.set(p,i);i+=p.length;}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer));
}
function base64(text) {
  const bytes=enc.encode(text); let bin="";
  for(let i=0;i<bytes.length;i+=8192) bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(bin);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const ghHeaders = (env) => ({"Authorization":"Bearer "+env.GITHUB_TOKEN,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"uri-wiki-editor"});
const docPath = (title) => ("w/"+title+".txt").split("/").map(encodeURIComponent).join("/");
const contentsUrl = (env, title) => "https://api.github.com/repos/"+env.GITHUB_REPO+"/contents/"+docPath(title);
function decodeBase64Utf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
// 현재 문서 상태: {status:"ok", sha, content} | {status:"missing"} | {status:"error"}
async function getDoc(env, title) {
  let r;
  try {
    r = await fetch(contentsUrl(env, title)+"?ref="+encodeURIComponent(env.GITHUB_BRANCH), {headers: ghHeaders(env)});
  } catch { return {status:"error"}; }
  if (r.status === 404) return {status:"missing"};
  if (!r.ok) return {status:"error"};
  try {
    const f = await r.json();
    if (f.type !== "file" || f.encoding !== "base64" || !/^[0-9a-f]{40}$/i.test(f.sha)) return {status:"error"};
    return {status:"ok", sha:f.sha, content:decodeBase64Utf8(f.content)};
  } catch { return {status:"error"}; }
}
const configured = (env) => !!env.GITHUB_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO||"") && !!env.GITHUB_BRANCH;

export default {
  async fetch(req, env, opts) {
    const wait = (opts && opts.sleep) || sleep;
    const origin = req.headers.get("Origin");
    const allowed = !!env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN;
    const headers = {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin"};
    if (allowed) headers["Access-Control-Allow-Origin"]=origin;
    const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
    if (!allowed) return json({error:"허용되지 않은 사이트예요."},403);
    const url = new URL(req.url);
    if (url.pathname !== "/save" && url.pathname !== "/doc") return json({error:"없는 경로예요."},404);
    if (req.method==="OPTIONS") return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"600"}});

    // 문서 원본 읽기 (토큰으로 읽어서 GitHub의 비로그인 호출 제한(시간당 60회)을 피함)
    if (url.pathname === "/doc") {
      if (req.method !== "GET") return json({error:"지원하지 않는 요청이에요."},405);
      if (!configured(env)) return json({error:"편집 서버 설정이 아직 완료되지 않았어요."},503);
      const title = url.searchParams.get("title");
      if (!validTitle(title)) return json({error:"문서 이름이 올바르지 않아요."},400);
      const d = await getDoc(env, title);
      if (d.status === "missing") return json({exists:false});
      if (d.status !== "ok") return json({error:"문서를 불러오지 못했어요."},502);
      return json({exists:true, sha:d.sha, content:d.content});
    }

    if(req.method!=="POST") return json({error:"지원하지 않는 요청이에요."},405);
    if(!configured(env) || !env.WIKI_PASSWORD || env.WIKI_PASSWORD.length < 16)
      return json({error:"편집 서버 설정이 아직 완료되지 않았어요."},503);
    if(!/^application\/json(?:;|$)/i.test(req.headers.get("Content-Type")||"")) return json({error:"JSON 요청이 필요해요."},415);
    let body;
    try { body=await readBody(req); } catch(e) { return json({error:"요청이 너무 크거나 형식이 잘못됐어요."},e.message==="large"?413:400); }
    if(!body || typeof body!=="object" || typeof body.password!=="string" || body.password.length>256 ||
       !await constantEqual(body.password,env.WIKI_PASSWORD)) return json({error:"공용 비밀번호가 올바르지 않아요."},401);
    const {title,sha,content,author,summary=""}=body;
    if(!validTitle(title) || !(sha===null || typeof sha==="string" && /^[a-f0-9]{40}$/i.test(sha)) ||
       typeof content!=="string" || !content.trim() || enc.encode(content).length>MAX_DOC ||
       /[\u0000-\u0002]/.test(content) || !safeText(author,30) || !author.trim() || !safeText(summary,100))
      return json({error:"문서 이름, 내용 또는 편집자 정보가 올바르지 않아요."},400);
    const payload={message:"[위키 편집: "+author.trim()+"] "+title+(summary.trim()?" - "+summary.trim():""),branch:env.GITHUB_BRANCH,content:base64(content)};
    if(sha!==null) payload.sha=sha;

    // 여러 명이 동시에 저장하면, 서로 다른 문서여도 GitHub이 같은 브랜치에 커밋이 몰려서
    // 409(브랜치가 그새 바뀜)를 돌려줄 때가 있어요. 이 문서 자체가 그대로면 잠깐 쉬었다가 다시 저장해요.
    const MAX_TRIES = 5;
    for (let attempt = 1; ; attempt++) {
      let response;
      try {
        response=await fetch(contentsUrl(env, title),{method:"PUT",headers:{...ghHeaders(env),"Content-Type":"application/json"},body:JSON.stringify(payload)});
      } catch { return json({error:"GitHub 접속에 실패했어요. 다시 시도하기 전에 문서 이력을 확인해 주세요."},502); }
      if (response.ok) {
        let saved; try { saved = await response.json(); } catch { saved = null; }
        if(!saved?.commit?.sha) return json({error:"저장 결과를 확인하지 못했어요. 문서 이력을 확인해 주세요."},502);
        return json({ok:true,commit:saved.commit.sha});
      }
      if (response.status!==409 && response.status!==422) return json({error:"GitHub 저장 권한 또는 서버 설정을 확인해 주세요."},502);
      // 이 문서가 정말 다른 사람에 의해 바뀌었는지 확인
      const now = await getDoc(env, title);
      const untouched = sha === null ? now.status === "missing" : (now.status === "ok" && now.sha === sha);
      if (!untouched || attempt >= MAX_TRIES)
        return json({error: untouched
          ? "지금 저장하는 사람이 많아요. 잠시 뒤 다시 저장해 주세요."
          : "다른 사람이 이 문서를 먼저 고쳤어요. 작성 내용을 복사한 뒤 최신 문서를 다시 열어 주세요."},409);
      await wait(250 * attempt + Math.floor(Math.random() * 250));
    }
  }
};
