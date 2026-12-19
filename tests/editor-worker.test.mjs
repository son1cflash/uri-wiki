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
