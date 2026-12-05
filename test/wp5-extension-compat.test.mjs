import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildSourceSite } from '../src/build/build.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const reader = process.env.SYP807_EXTENSION_DIR;
// Scenario: A Web build is consumed through the exact extension reader, then individual artifacts are corrupted.
// Purpose: Reject bad pointers, terms, representative files, older releases and incorrect source commits before deployment.
test('InterT10_extension_reader_accepts_all_versions_and_rejects_isolated_corruption', {skip: !reader && 'SYP807_EXTENSION_DIR is not configured'}, async t => {
 const temp = await mkdtemp(path.join(root, '.static-build-staging-syp807-'));
 t.after(() => rm(temp, {recursive:true, force:true}));
 for (const name of ['web','content/history','content/authoring/v2','content/reference']) await cp(path.join(root,name), path.join(temp,name), {recursive:true});
 await buildSourceSite({root:temp,sourceData:path.join(root,'test/fixtures/source-data'),fixture:true});
 const dist=path.join(temp,'dist');
 const version=JSON.parse(await readFile(path.join(dist,'version.json')));
 const current=version.game_releases.find(x=>x.game_version===version.game_version);
 const manifest=JSON.parse(await readFile(path.join(dist,current.manifest_path.slice(1))));
 const commit=manifest.source.commit;
 const run=(sha=commit)=>spawnSync(process.execPath,[path.join(root,'scripts/verify-extension-compat.mjs'),dist,reader,sha],{encoding:'utf8'});
 const valid=run(); assert.equal(valid.status,0,valid.stderr); for(const release of version.game_releases) assert.ok(valid.stdout.includes(release.game_version));
 assert.notEqual(run('f'.repeat(40)).status,0,'wrong source commit');
 const older=version.game_releases.find(x=>x.game_version!==version.game_version); assert.ok(older);
 const oldManifest=JSON.parse(await readFile(path.join(dist,older.manifest_path.slice(1))));
 const detail=manifest.files.find(x=>x.kind==='skill'); const oldDetail=oldManifest.files.find(x=>x.kind==='skill'); assert.ok(detail && oldDetail);
 for(const [label,relative] of [['pointer','version.json'],['terms',`data/${current.data_revision}/domains/terms.json`],['detail',`data/${current.data_revision}/${detail.path}`],['old detail',`data/${older.data_revision}/${oldDetail.path}`]]) {
  const file=path.join(dist,relative), original=await readFile(file), changed=Buffer.from(original); changed[Math.floor(changed.length/2)] ^= 1;
  await writeFile(file,changed); const result=run(); await writeFile(file,original); assert.notEqual(result.status,0,label);
 }
});

