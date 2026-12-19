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
export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    const allowed = !!env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN;
    const headers = {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin"};
    if (allowed) headers["Access-Control-Allow-Origin"]=origin;
    const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
    if (!allowed) return json({error:"허용되지 않은 사이트예요."},403);
    if (new URL(req.url).pathname !== "/save") return json({error:"없는 경로예요."},404);
    if (req.method==="OPTIONS") return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"600"}});
    if(req.method!=="POST") return json({error:"지원하지 않는 요청이에요."},405);
    if(!env.GITHUB_TOKEN || !env.WIKI_PASSWORD || env.WIKI_PASSWORD.length < 16 || !/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO||"") || !env.GITHUB_BRANCH)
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
    const path=("w/"+title+".txt").split("/").map(encodeURIComponent).join("/");
    const url="https://api.github.com/repos/"+env.GITHUB_REPO+"/contents/"+path;
    const payload={message:"[위키 편집: "+author.trim()+"] "+title+(summary.trim()?" - "+summary.trim():""),branch:env.GITHUB_BRANCH,content:base64(content)};
    if(sha!==null) payload.sha=sha;
    let response;
    try {
      response=await fetch(url,{method:"PUT",headers:{"Authorization":"Bearer "+env.GITHUB_TOKEN,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"uri-wiki-editor","Content-Type":"application/json"},body:JSON.stringify(payload)});
    } catch { return json({error:"GitHub 접속에 실패했어요. 다시 시도하기 전에 문서 이력을 확인해 주세요."},502); }
    if(response.status===409 || response.status===422) return json({error:"다른 편집과 충돌했거나 문서가 이미 있어요. 작성 내용을 복사한 뒤 최신 문서를 다시 열어 주세요."},409);
    if(!response.ok) return json({error:"GitHub 저장 권한 또는 서버 설정을 확인해 주세요."},502);
    const saved=await response.json();
    if(!saved.commit?.sha) return json({error:"저장 결과를 확인하지 못했어요. 문서 이력을 확인해 주세요."},502);
    return json({ok:true,commit:saved.commit.sha});
  }
};
