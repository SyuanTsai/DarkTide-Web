import { spawnSync } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const sha=/^[0-9a-f]{40}$/;
export async function readLiveRelease(extensionDir, fetchImpl=globalThis.fetch) {
 const require=createRequire(import.meta.url);
 const {fetchRelease}=require(path.join(path.resolve(extensionDir),'extension/shared/loader.js'));
 return fetchRelease({fetchImpl});
}
export async function decideHandoff({repo,candidate,readLiveRelease:readLive,git=(...args)=>spawnSync('git',['-C',repo,...args],{encoding:'utf8'})}) {
 if (!repo || !sha.test(candidate || '') || typeof readLive !== 'function') throw new Error('Invalid handoff arguments');
 const run=(...args)=>{
  const result=git(...args);
  if(result.error || result.status===null || result.status===undefined) throw new Error('Git command failed');
  return result;
 };
 const shallow=run('rev-parse','--is-shallow-repository');
 if(shallow.status!==0 || shallow.stdout.trim()!=='false') throw new Error('Source history must be complete');
 const ancestor=(a,b)=>{
  const result=run('merge-base','--is-ancestor',a,b);
  if(result.status===0) return true;
  if(result.status===1) return false;
  throw new Error('Git ancestry check failed');
 };
 if(!ancestor(candidate,'refs/remotes/origin/main')) throw new Error('Candidate is not in origin/main');
 const release=await readLive(); const current=release?.manifest?.source?.commit;
 if(!sha.test(current || '')) throw new Error('Invalid live source commit');
 if(ancestor(candidate,current)) return false;
 if(ancestor(current,candidate)) return true;
 throw new Error('Candidate and live source histories diverged');
}
async function main() {
 const [repo,extension,candidate,...extra]=process.argv.slice(2);
 if(!repo || !extension || !sha.test(candidate || '') || extra.length || !process.env.GITHUB_OUTPUT) {
  throw new Error('Usage: verify-source-handoff.mjs <source-data> <extension> <source commit>');
 }
 const deploy=await decideHandoff({repo,candidate,readLiveRelease:()=>readLiveRelease(extension)});
 await appendFile(process.env.GITHUB_OUTPUT,`deploy=${deploy}\n`);
 console.log(deploy ? 'Automatic candidate is newer; deployment allowed' : 'Automatic candidate is current or older; deployment skipped');
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
