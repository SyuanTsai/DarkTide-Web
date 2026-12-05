import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, cp, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { buildSourceSite } from '../src/build/build.mjs';
import { decideHandoff, readLiveRelease } from '../scripts/verify-source-handoff.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const reader=process.env.SYP807_EXTENSION_DIR;
async function dag(t) {
 const repo=await mkdtemp(path.join(root,'.static-build-staging-dag-')); t.after(()=>rm(repo,{recursive:true,force:true}));
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init');git('config','user.name','Fixture');git('config','user.email','fixture@example.test');
 const commit=async name=>{await writeFile(path.join(repo,'file'),name);git('add','file');git('commit','-m',name);return git('rev-parse','HEAD');};
 const x=await commit('X'),a=await commit('A'),b=await commit('B');git('update-ref','refs/remotes/origin/main',b);git('checkout','--detach',x);const d=await commit('D');return {repo,x,a,b,d};
}
const live=commit=>async()=>({manifest:{source:{commit}}});
// Scenario: A, B and X form an ordered main history, and the deployed commit varies.
// Purpose: Prevent stale or duplicate automatic deployment while permitting a genuine successor.
test('InterT10_orders_candidate_against_live_commit',async t=>{
 const {repo,x,a,b}=await dag(t);
 assert.equal(await decideHandoff({repo,candidate:a,readLiveRelease:live(b)}),false);
 assert.equal(await decideHandoff({repo,candidate:a,readLiveRelease:live(a)}),false);
 assert.equal(await decideHandoff({repo,candidate:a,readLiveRelease:live(x)}),true);
});
// Scenario: A candidate or live commit is divergent, unknown, or cannot be checked.
// Purpose: Fail closed instead of deploying when history or live state cannot be verified.
test('InterT20_rejects_divergence_unknown_and_unavailable_state',async t=>{
 const {repo,x,a,d}=await dag(t);
 await assert.rejects(decideHandoff({repo,candidate:d,readLiveRelease:live(x)}));
 await assert.rejects(decideHandoff({repo,candidate:a,readLiveRelease:live(d)}));
 await assert.rejects(decideHandoff({repo,candidate:'f'.repeat(40),readLiveRelease:live(x)}));
 await assert.rejects(decideHandoff({repo,candidate:a,readLiveRelease:live('f'.repeat(40))}));
 await assert.rejects(decideHandoff({repo,candidate:a,readLiveRelease:async()=>{throw Error('offline');}}));
 await assert.rejects(decideHandoff({repo,candidate:a,readLiveRelease:live(x),git:()=>({status:128})}));
 await assert.rejects(decideHandoff({repo,candidate:a,readLiveRelease:live(x),git:()=>({error:Error('spawn')})}));
 await assert.rejects(decideHandoff({repo,candidate:a,readLiveRelease:live(x),git:()=>({status:0,stdout:'true\n'})}));
});
// Scenario: The pinned production reader receives bytes from a local build through a fake fetch.
// Purpose: Require the real pointer, manifest hash and revision checks before trusting source.commit.
test('InterT30_pinned_reader_rejects_corrupted_manifest_and_revision',{skip:!reader && 'SYP807_EXTENSION_DIR is not configured'},async t=>{
 const temp=await mkdtemp(path.join(root,'.static-build-staging-live-'));t.after(()=>rm(temp,{recursive:true,force:true}));
 for(const name of ['web','content/history','content/authoring/v2','content/reference'])await cp(path.join(root,name),path.join(temp,name),{recursive:true});
 await buildSourceSite({root:temp,sourceData:path.join(root,'test/fixtures/source-data'),fixture:true});
 const dist=path.join(temp,'dist'),version=JSON.parse(await readFile(path.join(dist,'version.json')));
 const pointer=version.game_releases.find(row=>row.game_version===version.game_version);
 const versionBytes=await readFile(path.join(dist,'version.json')),manifestBytes=await readFile(path.join(dist,pointer.manifest_path.slice(1)));
 const {ORIGIN}=createRequire(import.meta.url)(path.resolve(reader,'extension/shared/loader.js'));
 const fetchFor=(v,m)=>async request=>{const url=new URL(request);assert.equal(url.origin,ORIGIN);const bytes=url.pathname==='/version.json'?v:m;const r=new Response(bytes,{headers:{'content-type':'application/json'}});return {ok:r.ok,status:r.status,redirected:false,url:url.href,headers:r.headers,body:r.body};};
 assert.ok((await readLiveRelease(reader,fetchFor(versionBytes,manifestBytes))).manifest.source.commit);
 const altered=Buffer.from(manifestBytes);altered[20]^=1;
 await assert.rejects(readLiveRelease(reader,fetchFor(versionBytes,altered)));
 const bad=structuredClone(version);bad.data_revision='f'.repeat(64);
 await assert.rejects(readLiveRelease(reader,fetchFor(Buffer.from(JSON.stringify(bad)),manifestBytes)));
});

// Scenario: Each ancestry invocation returns success, non-ancestor, or an unexpected Git failure.
// Purpose: Distinguish exit 1 from errors in both ordering directions and the origin/main check.
test('UnitT40_git_exit_codes_are_strict_for_each_ancestry_check',async()=>{
 const candidate='a'.repeat(40), current='b'.repeat(40);
 const run=statuses=>{let n=0;return decideHandoff({repo:'fixture',candidate,readLiveRelease:live(current),git:(...args)=>args[0]==='rev-parse'?{status:0,stdout:'false\n'}:{status:statuses[n++]}});};
 assert.equal(await run([0,1,0]),true);
 assert.equal(await run([0,0]),false);
 for(const statuses of [[1],[128],[0,128],[0,1,128],[0,1,1]]) await assert.rejects(run(statuses));
});

// Scenario: The actual CLI reads a locally built publication through a fake fetch and compares a real Git history.
// Purpose: Check the runner output and ensure reader failure cannot write a deployment decision.
test('InterT50_cli_outputs_decision_and_fails_closed',{skip:!reader && 'SYP807_EXTENSION_DIR is not configured'},async t=>{
 const {repo,x,a}=await dag(t);
 assert.equal(spawnSync('git',['-C',repo,'checkout','--detach',x]).status,0);
 await cp(path.join(root,'test/fixtures/source-data/data'),path.join(repo,'data'),{recursive:true});
 const build=await mkdtemp(path.join(root,'.static-build-staging-cli-'));t.after(()=>rm(build,{recursive:true,force:true}));
 for(const name of ['web','content/history','content/authoring/v2','content/reference'])await cp(path.join(root,name),path.join(build,name),{recursive:true});
 await buildSourceSite({root:build,sourceData:repo,sourceDataCommit:x,fixture:true});
 const preloader=path.join(build,'fake-fetch.mjs');
 await writeFile(preloader,`import {readFile} from 'node:fs/promises'; import path from 'node:path'; globalThis.fetch=async request=>{const u=new URL(request);if(u.origin!=='https://darktide.tw-syuan.com') throw Error('unexpected origin');if(process.env.FAKE_FAIL) throw Error('offline');const bytes=await readFile(path.join(process.env.FAKE_DIST,u.pathname.slice(1)));const r=new Response(bytes,{headers:{'content-type':'application/json'}});return {ok:r.ok,status:r.status,redirected:false,url:u.href,headers:r.headers,body:r.body};};`);
 const output=path.join(build,'output');
 const run=extra=>spawnSync(process.execPath,['--import',pathToFileURL(preloader).href,path.join(root,'scripts/verify-source-handoff.mjs'),repo,reader,a],{encoding:'utf8',env:{...process.env,FAKE_DIST:path.join(build,'dist'),GITHUB_OUTPUT:output,...extra}});
 const good=run({});assert.equal(good.status,0,good.stderr);assert.equal(await readFile(output,'utf8'),'deploy=true\n');
 const bad=run({FAKE_FAIL:'1'});assert.notEqual(bad.status,0);assert.equal(await readFile(output,'utf8'),'deploy=true\n');
});
