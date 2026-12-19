import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSourceSite } from '../src/build/build.mjs';
import { verifyStaticPackage } from '../src/static/verify.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createStaticServer } from '../scripts/serve.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { verifySourceStaticFiles } from '../src/build/verify.mjs';
import { sha256, hashNamedFiles, jsonBytes } from '../src/static/common.mjs';
import { mixedSourceFixture, collectFiles, sourceSizes, transportOptions } from './syp391-fixture.mjs';
import { MAX_EMITTED_FILE_BYTES, RAW_SOURCE_MIRROR_FILE } from '../src/static/size-guard.mjs';
import { w14HistoryPublicPaths } from '../scripts/content/contract-w14-history.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
// Scenario: Legal blessing IDs contain enough repeated characters or separators to exceed filesystem filename limits.
// Purpose: A complete build keeps their shard names bounded and the browser can load each original ID.
test('InterT06_長祝福ID完整建置與用戶端讀取', async () => {
  const temp = await mkdtemp(path.join(root, '.static-build-staging-wp5-long-blessing-'));
  try {
    for (const name of ['web', 'content/history', 'content/authoring/v2', 'content/reference', 'test/fixtures/source-data']) await cp(path.join(root, name), path.join(temp, name), { recursive: true });
    const source = path.join(temp, 'test/fixtures/source-data');
    const blessingsFile = path.join(source, 'data/9.9.2/blessings.json');
    const blessings = JSON.parse(await readFile(blessingsFile));
    const ids = ['darktide:blessing:' + 'a'.repeat(240), 'darktide:blessing:' + ':'.repeat(100)];
    blessings.items.slice(0, ids.length).forEach((item, i) => { item.id = ids[i]; });
    await writeFile(blessingsFile, JSON.stringify(blessings));
    const opts = { root: temp, sourceData: source, fixture: true };
    await buildSourceSite(opts);
    const version = JSON.parse(await readFile(path.join(temp, 'dist/version.json')));
    const pointer = version.game_releases.find(row => row.game_version === version.game_version);
    const manifest = JSON.parse(await readFile(path.join(temp, 'dist', pointer.manifest_path.slice(1))));
    const index = JSON.parse(await readFile(path.join(temp, 'dist', 'data', manifest.dataRevision, 'domains/blessings-index.json')));
    const shards = ids.map(id => index.items.find(item => item.id === id));
    assert.ok(shards.every(item => item && path.basename(item.path).length <= 64));
    const server = await createStaticServer({ distPath: path.join(temp, 'dist') });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const client = createSourceClient({ build: version, fetchImpl: url => fetch(new URL(url, origin)) });
      for (let i = 0; i < ids.length; i++) {
        const result = await client.load({ pathname: '/blessings/', search: `?id=${encodeURIComponent(ids[i])}` });
        assert.equal(result.domains.find(domain => domain.kind === 'blessing').document.items[0].id, ids[i]);
      }
    } finally { await new Promise(resolve => server.close(resolve)); }
  } finally { await rm(temp, { recursive: true, force: true }); }
});
// Scenario: A valid family exceeds typical Windows filename limits when hex encoded.
// Purpose: The complete build emits a bounded, deterministic filename and preserves the family.
test('InterT05_長型號完整建置與檔名長度', async () => {
  const temp = await mkdtemp(path.join(root, '.static-build-staging-wp5-long-'));
  try {
    for (const name of ['web', 'content/history', 'content/authoring/v2', 'content/reference', 'test/fixtures/source-data']) await cp(path.join(root, name), path.join(temp, name), { recursive: true });
    const file = path.join(temp, 'test/fixtures/source-data/data/9.9.2/weapons.json');
    const data = JSON.parse(await readFile(file)); const family = 'family_' + 'a'.repeat(119);
    data.items[0].values.family = family; await writeFile(file, JSON.stringify(data));
    const opts = { root: temp, sourceData: path.join(temp, 'test/fixtures/source-data'), fixture: true };
    await buildSourceSite(opts);
    const version = JSON.parse(await readFile(path.join(temp, 'dist/version.json')));
    const pointer = version.game_releases.find(row => row.game_version === version.game_version);
    const manifest = JSON.parse(await readFile(path.join(temp, 'dist', pointer.manifest_path.slice(1))));
    const index = JSON.parse(await readFile(path.join(temp, 'dist', 'data', manifest.dataRevision, 'domains/weapons-index.json')));
    const shard = index.items.find(item => item.family === family).path;
    assert.ok(path.basename(shard).length <= 64);
    await buildSourceSite(opts);
    assert.ok(await readFile(path.join(temp, 'dist', 'data', manifest.dataRevision, shard)));
  } finally { await rm(temp, { recursive: true, force: true }); }
});
// Scenario: Build all fixture versions twice and check the contract before and after corrupting a weapon shard.
// Purpose: Verify the complete byte closure, original data, headers, and Source-Data CLI exit behavior.
test('InterT10_完整建置與分檔契約檢查', async () => {
  const temp=await mkdtemp(path.join(root,'.static-build-staging-wp5-test-'));
  try {
    for(const name of ['web','content/history','content/authoring/v2', 'content/reference'])await cp(path.join(root,name),path.join(temp,name),{recursive:true});
    const opts={root:temp,sourceData:path.join(root,'test/fixtures/source-data'),fixture:true};
    await buildSourceSite(opts);
    const collect=async(dir,prefix='')=>{const files=new Map();for(const entry of await readdir(dir,{withFileTypes:true})){const name=prefix+entry.name;if(entry.isDirectory())for(const [k,v] of await collect(path.join(dir,entry.name),name+'/'))files.set(k,v);else files.set(name,await readFile(path.join(dir,entry.name)));}return files;};
    const first=await collect(path.join(temp,'dist'));await buildSourceSite(opts);assert.deepEqual(await collect(path.join(temp,'dist')),first);
    const verified=await verifyStaticPackage(path.join(temp,'dist'));assert.equal(verified.game_releases.length,2);
    assert.ok(!first.has('history/1.13.1/player-index.json'));
    assert.ok(w14HistoryPublicPaths().every(name => first.has(name)));
    for (const [name, bytes] of first) assert.ok(bytes.length <= MAX_EMITTED_FILE_BYTES || RAW_SOURCE_MIRROR_FILE.test(name), name);
    assert.deepEqual(first.get('source-data/current.json'),await readFile(path.join(root,'test/fixtures/source-data/data/current.json')));
    const headers=first.get('_headers').toString();assert.match(headers,/Access-Control-Allow-Origin: \*/);assert.match(headers,/Access-Control-Allow-Methods: GET, HEAD/);
    assert.match(headers,/\/source-data\/current.json\n  ! Cache-Control\n  Cache-Control: no-cache/);
    const server=await createStaticServer({distPath:path.join(temp,'dist')});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
      const origin=`http://127.0.0.1:${server.address().port}`;
      for(const method of ['GET','HEAD']){const response=await fetch(origin+'/source-data/current.json',{method});assert.equal(response.headers.get('content-type'),'application/json; charset=utf-8');assert.equal(response.headers.get('access-control-allow-origin'),'*');assert.match(response.headers.get('cache-control'),/no-cache/);}
      assert.match((await fetch(origin+'/source-data/9.9.1/skills.json')).headers.get('cache-control'),/immutable/);
      assert.equal((await fetch(origin+'/source-data/current.json',{method:'POST'})).status,405);
    }finally{await new Promise(resolve=>server.close(resolve));}
    const cliArgs = [path.join(root, 'scripts/content/contract-release.mjs'), '--root', path.join(temp, 'dist')];
    const valid = spawnSync(process.execPath, cliArgs, { encoding: 'utf8' });
    assert.equal(valid.status, 0, valid.stderr);
    assert.match(valid.stdout, /Source-Data contract validation passed: releases=2/);

    const weaponShard = [...first.keys()].find(name => name.includes('/domains/weapons/'));
    assert.ok(weaponShard);
    await writeFile(path.join(temp, 'dist', weaponShard), '{}');
    const invalid = spawnSync(process.execPath, cliArgs, { encoding: 'utf8' });
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /contract validation failed: .*weapons\//i);
  } finally {await rm(temp,{recursive:true,force:true});}
});

// Scenario: Invalid inputs are supplied before any output directory exists.
// Purpose: A missing current file, invalid data, validator failure or wrong commit never emits dist.
test('InterT20_驗證失敗不產生dist且先執行來源validator',async()=>{
  const temp=await mkdtemp(path.join(root,'.static-build-staging-wp5-fail-'));
  try{
    const source=path.join(temp,'source');await cp(path.join(root,'test/fixtures/source-data'),source,{recursive:true});
    const opts={root:temp,sourceData:source,fixture:true};
    const current=path.join(source,'data/current.json'),bytes=await readFile(current);await rm(current);
    await assert.rejects(buildSourceSite(opts),/current.json/);await assert.rejects(readFile(path.join(temp,'dist/index.html')),/ENOENT/);await writeFile(current,bytes);
    const skillFile=path.join(source,'data/9.9.2/skills.json');const skillBytes=await readFile(skillFile);const d=JSON.parse(skillBytes);d.gameVersion='9.9.1';await writeFile(skillFile,JSON.stringify(d));
    await assert.rejects(buildSourceSite(opts),/metadata invalid/);await writeFile(skillFile,skillBytes);
    const git=(...args)=>execFileSync('git',['-C',source,...args],{stdio:'pipe'});git('init');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-m','fixture');
    await assert.rejects(buildSourceSite({...opts,sourceDataCommit:'0'.repeat(40)}),/HEAD/);
    await mkdir(path.join(source,'pipeline'),{recursive:true});await writeFile(path.join(source,'pipeline/validate.mjs'),'console.error("validator rejection");process.exit(1)');
    await assert.rejects(buildSourceSite(opts),/pipeline validation failed: validator rejection/);
    await assert.rejects(readFile(path.join(temp,'dist/index.html')),/ENOENT/);
  }finally{await rm(temp,{recursive:true,force:true});}
});

// Scenario: A staged build exceeds an injected output limit after a successful build.
// Purpose: The verifier rejects it before replacing the previous dist.
test('InterT30_output_limit_preserves_previous_dist', async () => {
  const temp = await mkdtemp(path.join(root,'.static-build-staging-limit-'));
  try {
    for (const name of ['web','content/history','content/authoring/v2','content/reference']) await cp(path.join(root,name),path.join(temp,name),{recursive:true});
    const opts = {root:temp,sourceData:path.join(root,'test/fixtures/source-data'),fixture:true};
    await buildSourceSite(opts); const before=await collectFiles(path.join(temp,'dist'));
    // The HTML shell is never split, so padding it past the limit must fail the build.
    const template=path.join(temp,'web','index.html');
    await writeFile(template,Buffer.concat([await readFile(template),Buffer.alloc(MAX_EMITTED_FILE_BYTES,0x20)]));
    await assert.rejects(buildSourceSite(opts),/emitted files exceed the per-file size limit: index\.html \(\d+ bytes > 524288\)/);
    assert.deepEqual(await collectFiles(path.join(temp,'dist')),before);
  } finally { await rm(temp,{recursive:true,force:true}); }
});
// Scenario: Any file, including the artifact manifest, exceeds a small injected limit.
// Purpose: Reject oversize files before parsing or trusting their metadata.
test('InterT40_output_limit_covers_every_directory_and_manifest', async () => {
  const temp = await mkdtemp(path.join(root,'.static-build-staging-guard-'));
  try {
    const oversized = Buffer.alloc(MAX_EMITTED_FILE_BYTES + 1, 0x20);
    for (const name of ['artifact-manifest.json','data/x','assets/x','history/x','source-data/x','source-data/9.9.1/skills.manifest.json','index.html']) {
      const dir=path.join(temp,String(name.length)+name.replace(/\W/g,'')); await mkdir(path.dirname(path.join(dir,name)),{recursive:true}); await writeFile(path.join(dir,name),oversized);
      await assert.rejects(verifyStaticPackage(dir),new RegExp('exceed the per-file size limit: '+name.replace(/\./g,'\\.')+' \\(524289 bytes'));
      // Exactly at the limit passes the size guard and fails later on content.
      await writeFile(path.join(dir,name),oversized.subarray(1));
      await assert.rejects(verifyStaticPackage(dir),error=>!/per-file size limit/.test(error.message));
    }
    // The raw /source-data/ mirror is the only exception (extension loader shard contract).
    for (const name of ['source-data/9.9.1/skills.json','source-data/9.9.1/weapons.part-0001.bin']) {
      assert.ok(RAW_SOURCE_MIRROR_FILE.test(name));
      const dir=path.join(temp,'raw'+name.replace(/\W/g,'')); await mkdir(path.dirname(path.join(dir,name)),{recursive:true}); await writeFile(path.join(dir,name),oversized);
      await assert.rejects(verifyStaticPackage(dir),error=>!/per-file size limit/.test(error.message));
      await assert.rejects(verifyStaticPackage(dir,{transportOptions:{maxBytes:4}}),/per-file size limit/);
    }
  } finally { await rm(temp,{recursive:true,force:true}); }
});

// Scenario: The built package contains manifests and an undeclared binary is inserted afterward.
// Purpose: Verify source closure and reject files absent from the transport manifest.
test('InterT50_source_transport_closure_and_headers', async t => {
  const temp = await mkdtemp(path.join(root, '.static-build-staging-transport-'));
  t.after(() => rm(temp, { recursive:true, force:true }));
  for (const name of ['web','content/history','content/authoring/v2','content/reference']) await cp(path.join(root,name),path.join(temp,name),{recursive:true});
  await buildSourceSite({root:temp,sourceData:path.join(root,'test/fixtures/source-data'),fixture:true});
  const dir = path.join(temp,'dist');
  const collect = async (folder, prefix='') => { const result = new Map(); for (const entry of await readdir(folder,{withFileTypes:true})) { const name = prefix + entry.name; if (entry.isDirectory()) for (const row of await collect(path.join(folder,entry.name),name+'/')) result.set(...row); else result.set(name,await readFile(path.join(folder,entry.name))); } return result; };
  const files = await collect(dir);
  const { verifySourceStaticFiles } = await import('../src/build/verify.mjs');
  const version = JSON.parse(files.get('version.json'));
  assert.doesNotThrow(() => verifySourceStaticFiles(files,version));
  files.set('source-data/9.9.1/skills.part-9999.bin',Buffer.from('extra'));
  assert.throws(() => verifySourceStaticFiles(files,version),/unexpected output file/);
  const headers = files.get('_headers').toString();
  assert.match(headers,/\/source-data\/\*\n  Content-Type: application\/json; charset=utf-8\n  Access-Control-Allow-Origin: \*\n  Access-Control-Allow-Methods: GET, HEAD\n  Cache-Control: public, max-age=31536000, immutable/);
  assert.match(headers,/\/source-data\/\*\.bin\n  ! Content-Type\n  Content-Type: application\/octet-stream/);
  assert.match(headers,/\/source-data\/current\.json\n  ! Cache-Control\n  Cache-Control: no-cache/);
  const server = await createStaticServer({distPath:dir});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve=>server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(origin+'/source-data/9.9.1/skills.manifest.json');
  assert.equal(response.headers.get('content-type'),'application/json; charset=utf-8');
  assert.equal(response.headers.get('access-control-allow-origin'),'*'); assert.equal(response.headers.get('access-control-allow-methods'),'GET, HEAD'); assert.match(response.headers.get('cache-control'),/immutable/);
  for (const name of ['missing.manifest.json','missing.part-0001.bin','missing.json']) {
    const missing = await fetch(origin+'/source-data/9.9.1/'+name,{headers:{Accept:'text/html'}});
    assert.equal(missing.status,404); assert.doesNotMatch(await missing.text(),/<html/i);
  }
});

// Scenario: Two versions cover single, dual and shards-only output with reduced limits.
// Purpose: Verify raw bytes, artifact closure, determinism and corruption through the full build.
test('InterT60_mixed_versions_preserve_transport_and_reject_corrupt_artifacts', async t => {
  const opts = await mixedSourceFixture(t);
  await buildSourceSite(opts);
  const dir = path.join(opts.root, 'dist'), files = await collectFiles(dir);
  const version = JSON.parse(files.get('version.json'));
  const verify = values => verifySourceStaticFiles(values, version, { transportOptions });
  const verified = verify(files);
  assert.equal(verified.game_releases.length, 2);
  assert.deepEqual(files.get('source-data/current.json'), opts.rawFiles.get('current.json'));
  const artifact = JSON.parse(files.get('artifact-manifest.json'));
  for (const [v, categories] of Object.entries(sourceSizes)) for (const [c, size] of Object.entries(categories)) {
    const prefix = `source-data/${v}/`, manifestName = `${prefix}${c}.manifest.json`;
    const manifest = JSON.parse(files.get(manifestName)), raw = opts.rawFiles.get(`${v}/${c}.json`);
    assert.equal(manifest.representation, size <= transportOptions.threshold ? 'single' : 'raw-byte-shards');
    assert.equal(manifest.totalBytes, size); assert.equal(manifest.totalSha256, sha256(raw));
    assert.equal(manifest.parts.length, size <= transportOptions.threshold ? 1 : Math.ceil(size / transportOptions.threshold));
    const chunks = manifest.parts.map((part, i) => {
      const bytes = files.get(prefix + part.path);
      assert.equal(part.index, i + 1); assert.equal(part.offset, i * transportOptions.threshold);
      assert.equal(part.sizeBytes, bytes.length); assert.equal(part.sha256, sha256(bytes));
      assert.deepEqual(bytes, raw.subarray(part.offset, part.offset + part.sizeBytes));
      return bytes;
    });
    assert.deepEqual(Buffer.concat(chunks), raw);
    assert.equal(files.has(`${prefix}${c}.json`), size <= transportOptions.maxBytes);
    if (size <= transportOptions.maxBytes) assert.deepEqual(files.get(`${prefix}${c}.json`), raw);
    for (const name of [manifestName, ...manifest.parts.map(p => prefix + p.path), ...(size <= transportOptions.maxBytes ? [`${prefix}${c}.json`] : [])]) {
      assert.deepEqual(artifact.files.find(row => row.path === name), { path: name, size_bytes: files.get(name).length, sha256: sha256(files.get(name)) });
      assert.ok(verified.source_files.some(row => row.path === '/' + name));
    }
    if (size > transportOptions.maxBytes) assert.ok(!verified.source_files.some(row => row.path === `/${prefix}${c}.json`));
  }
  assert.equal((await verifyStaticPackage(dir, { transportOptions })).build_id, version.build_id);
  await buildSourceSite(opts); assert.deepEqual(await collectFiles(dir), files);
  const part = 'source-data/9.9.2/weapons.part-0002.bin';
  for (const [name, change, message] of [
    ['undeclared', values => values.set('source-data/9.9.2/weapons.part-9999.bin', Buffer.from('extra')), /unexpected output file/],
    ['missing', values => values.delete(part), /invalid source transport/],
    ['changed', values => values.set(part, Buffer.alloc(files.get(part).length)), /invalid source transport/],
  ]) {
    const changed = new Map(files); change(changed);
    assert.throws(() => verify(changed), message, name);
  }
});
// Scenario: GET and HEAD hit actual shards, manifests, current and absent source URLs with HTML navigation headers.
// Purpose: Check the local HTTP server's MIME, CORS, caching and true 404 behavior on built bytes.
test('InterT70_transport_HTTP_GET_and_HEAD_headers_and_missing_files', async t => {
  const opts = await mixedSourceFixture(t); await buildSourceSite(opts);
  const server = await createStaticServer({ distPath: path.join(opts.root, 'dist'), transportOptions });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const method of ['GET', 'HEAD']) {
    for (const [name, mime, cache] of [
      ['9.9.2/weapons.part-0001.bin', 'application/octet-stream', /immutable/],
      ['9.9.2/weapons.manifest.json', 'application/json; charset=utf-8', /immutable/],
      ['current.json', 'application/json; charset=utf-8', /no-cache/],
    ]) {
      const response = await fetch(`${origin}/source-data/${name}`, { method });
      assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), mime);
      assert.equal(response.headers.get('access-control-allow-origin'), '*');
      assert.equal(response.headers.get('access-control-allow-methods'), 'GET, HEAD');
      assert.match(response.headers.get('cache-control'), cache);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (method === 'HEAD') assert.equal(bytes.length, 0);
      else assert.deepEqual(bytes, await readFile(path.join(opts.root, 'dist/source-data', name)));
    }
    for (const name of ['missing.manifest.json', 'weapons.part-9999.bin', 'weapons.json']) {
      const response = await fetch(`${origin}/source-data/9.9.2/${name}`, { method, headers: { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' } });
      assert.equal(response.status, 404, `${method} ${name}`);
      assert.doesNotMatch(response.headers.get('content-type'), /text\/html/);
      assert.doesNotMatch(await response.text(), /<!doctype html|<html/i);
    }
  }
});

// Scenario: A manifest total hash changes and every artifact/build identity is recalculated.
// Purpose: Require semantic source manifest validation even for an internally resealed package.
test('InterT80_resealed_transport_manifest_still_requires_validation', async t => {
  const opts = await mixedSourceFixture(t); await buildSourceSite(opts);
  const files = await collectFiles(path.join(opts.root, 'dist'));
  const name = 'source-data/9.9.2/weapons.manifest.json', manifest = JSON.parse(files.get(name));
  manifest.totalSha256 = '0'.repeat(64); files.set(name, jsonBytes(manifest));
  const version = JSON.parse(files.get('version.json')), previous = version.build_id;
  version.build_id = hashNamedFiles(new Map([...files].filter(([name]) => /^(data|source-data|assets|history)\//.test(name))));
  files.set('version.json', jsonBytes(version));
  files.set('index.html', Buffer.from(files.get('index.html').toString().replaceAll(previous, version.build_id)));
  const artifact = JSON.parse(files.get('artifact-manifest.json')); artifact.build_id = version.build_id;
  artifact.files = artifact.files.map(row => ({ path: row.path, size_bytes: files.get(row.path).length, sha256: sha256(files.get(row.path)) }));
  files.set('artifact-manifest.json', jsonBytes(artifact));
  assert.throws(() => verifySourceStaticFiles(files, version, { transportOptions }), /invalid source transport/);
});
