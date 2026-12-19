import { test } from "node:test";
import assert from "node:assert/strict";
import worker, {validTitle} from "../worker/worker.mjs";
const origin="https://son1cflash.github.io";
const env={ALLOWED_ORIGIN:origin,GITHUB_REPO:"son1cflash/uri-wiki",GITHUB_BRANCH:"main",GITHUB_TOKEN:"test-placeholder-only",WIKI_PASSWORD:"test-passphrase-12345"};
const good={title:"세상탈출/시험 문서",sha:"a".repeat(40),content:"== 개요 ==\n내용",author:"테스트",summary:"수정",password:env.WIKI_PASSWORD};
const req=(body, from=origin)=>new Request("https://worker.example/save",{method:"POST",headers:{Origin:from,"Content-Type":"application/json"},body:JSON.stringify(body)});
test("제목 검증",()=>{ for (const t of ["../config.js","a/../b","/a","a//b","a/.secret","a\\b"," a","a?b","a#b"]) assert.equal(validTitle(t),false,t); assert.equal(validTitle("세상탈출/어록"),true); });
test("위조 origin, 미설정, 인증 실패, 잘못된 입력 차단",async()=>{
 assert.equal((await worker.fetch(req(good,"https://other.example"),env)).status,403);
 assert.equal((await worker.fetch(req(good),{...env,GITHUB_TOKEN:""})).status,503);
 assert.equal((await worker.fetch(req({...good,password:"bad"}),env)).status,401);
 assert.equal((await worker.fetch(req({...good,title:"../config.js"}),env)).status,400);
 assert.equal((await worker.fetch(req({...good,sha:"oops"}),env)).status,400);
 assert.equal((await worker.fetch(req({...good,content:"a".repeat(132000)}),env)).status,400);
});
test("성공, 새 문서, 충돌 처리 (GitHub mock)",async()=>{
 const old=globalThis.fetch; let status=200; let last;
 globalThis.fetch=async (url,opts)=>{last={url,opts,body:JSON.parse(opts.body)};return new Response(JSON.stringify({commit:{sha:"b".repeat(40)}}),{status});};
 try {
  let r=await worker.fetch(req(good),env); assert.equal(r.status,200);assert.equal((await r.json()).ok,true);
  assert.ok(last.url.endsWith("/w/"+encodeURIComponent("세상탈출")+"/"+encodeURIComponent("시험 문서.txt")));
  assert.equal(last.body.sha,good.sha);assert.equal(Buffer.from(last.body.content,"base64").toString("utf8"),good.content);
  assert.equal(last.body.branch,"main");
  r=await worker.fetch(req({...good,sha:null}),env); assert.equal(r.status,200);assert.equal("sha" in last.body,false);
  status=409; assert.equal((await worker.fetch(req(good),env)).status,409);
  status=422; assert.equal((await worker.fetch(req(good),env)).status,409);
 } finally {globalThis.fetch=old;}
});

const noWait = { sleep: async () => {} };
const fileResp = (sha, text) => new Response(JSON.stringify({ type: "file", encoding: "base64", sha, content: Buffer.from(text).toString("base64") }), { status: 200 });
test("동시 저장: 다른 문서 때문에 409가 나면 다시 시도해서 저장", async () => {
  const old = globalThis.fetch; let puts = 0;
  globalThis.fetch = async (url, opts) => {
    if (opts?.method === "PUT") { puts++; return puts < 3 ? new Response("{}", { status: 409 }) : new Response(JSON.stringify({ commit: { sha: "c".repeat(40) } }), { status: 200 }); }
    return fileResp(good.sha, "옛 내용"); // 이 문서는 그대로
  };
  try {
    const r = await worker.fetch(req(good), env, noWait);
    assert.equal(r.status, 200); assert.equal(puts, 3);
  } finally { globalThis.fetch = old; }
});
test("동시 저장: 새 문서도 아직 없으면 다시 시도", async () => {
  const old = globalThis.fetch; let puts = 0;
  globalThis.fetch = async (url, opts) => {
    if (opts?.method === "PUT") { puts++; return puts < 2 ? new Response("{}", { status: 409 }) : new Response(JSON.stringify({ commit: { sha: "c".repeat(40) } }), { status: 200 }); }
    return new Response("{}", { status: 404 });
  };
  try { assert.equal((await worker.fetch(req({ ...good, sha: null }), env, noWait)).status, 200); } finally { globalThis.fetch = old; }
});
test("진짜 충돌: 같은 문서를 남이 먼저 고쳤으면 다시 시도하지 않음", async () => {
  const old = globalThis.fetch; let puts = 0;
  globalThis.fetch = async (url, opts) => {
    if (opts?.method === "PUT") { puts++; return new Response("{}", { status: 409 }); }
    return fileResp("d".repeat(40), "남이 고친 내용");
  };
  try {
    const r = await worker.fetch(req(good), env, noWait);
    assert.equal(r.status, 409); assert.equal(puts, 1); assert.match((await r.json()).error, /먼저 고쳤어요/);
  } finally { globalThis.fetch = old; }
});
test("문서 읽기(/doc): 토큰으로 읽고 비번은 필요 없음", async () => {
  const old = globalThis.fetch; let seenAuth;
  globalThis.fetch = async (url, opts) => { seenAuth = opts.headers.Authorization; return url.includes(encodeURIComponent("없는문서")) ? new Response("{}", { status: 404 }) : fileResp("e".repeat(40), "== 개요 ==\n안녕"); };
  const get = (t, from = origin) => new Request("https://worker.example/doc?title=" + encodeURIComponent(t), { headers: { Origin: from } });
  try {
    let r = await worker.fetch(get("김현서"), env); let j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.exists, true); assert.equal(j.sha, "e".repeat(40)); assert.equal(j.content, "== 개요 ==\n안녕");
    assert.equal(seenAuth, "Bearer " + env.GITHUB_TOKEN);
    r = await worker.fetch(get("없는문서"), env); assert.deepEqual(await r.json(), { exists: false });
    assert.equal((await worker.fetch(get("../config.js"), env)).status, 400);
    assert.equal((await worker.fetch(get("김현서", "https://other.example"), env)).status, 403);
  } finally { globalThis.fetch = old; }
});

const upReq = (body) => new Request("https://worker.example/upload", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const jpg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(100, 1)]).toString("base64");
test("사진 올리기: 비번 확인, 진짜 사진만, 서버가 이름 정함, 동시 저장 재시도", async () => {
  const old = globalThis.fetch; let puts = 0, last;
  globalThis.fetch = async (url, opts) => { puts++; last = { url, body: JSON.parse(opts.body) }; return new Response("{}", { status: puts < 2 ? 409 : 201 }); };
  try {
    assert.equal((await worker.fetch(upReq({ password: "bad", author: "a", data: jpg }), env, noWait)).status, 401);
    assert.equal(puts, 0);
    assert.equal((await worker.fetch(upReq({ password: env.WIKI_PASSWORD, author: "a", data: Buffer.from("<script>").toString("base64") }), env, noWait)).status, 415);
    const r = await worker.fetch(upReq({ password: env.WIKI_PASSWORD, author: "소닉", data: jpg, name: "../../config.js" }), env, noWait);
    const j = await r.json();
    assert.equal(r.status, 200); assert.equal(puts, 2);
    assert.match(j.name, /^업로드\/\d{14}-[0-9a-f]{6}\.jpg$/);
    assert.ok(last.url.includes("/contents/files/" + encodeURIComponent("업로드") + "/"));
    assert.equal(last.body.content, jpg); assert.equal("sha" in last.body, false);
    const big = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(3 * 1024 * 1024)]).toString("base64");
    assert.equal((await worker.fetch(upReq({ password: env.WIKI_PASSWORD, author: "a", data: big }), env, noWait)).status, 413);
  } finally { globalThis.fetch = old; }
});
