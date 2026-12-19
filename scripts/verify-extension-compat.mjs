import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const [distArg, extensionArg, expectedCommit, ...flags] = process.argv.slice(2);
if (!distArg || !extensionArg || !/^[0-9a-f]{40}$/.test(expectedCommit || '') || flags.some(flag => flag !== '--snapshot')) throw new Error('Usage: verify-extension-compat.mjs <dist> <extension> <source commit> [--snapshot]');
const checkSnapshot = flags.includes('--snapshot');
const dist = path.resolve(distArg), extension = path.resolve(extensionArg);
const require = createRequire(import.meta.url);
const shared = name => require(path.join(extension, 'extension/shared', name + '.js'));
const { ORIGIN, downloadSnapshot } = shared('loader');
const { createReleaseStore } = shared('snapshot-store');
const { createReleaseCoordinator } = shared('update-coordinator');
const { createMessageHandler } = shared('service-worker');
const { createReleaseClient } = shared('client');
const { memoryIndexedDB } = require(path.join(extension, 'tests/helpers/memory-indexeddb.cjs'));
async function transport(request) {
 const url = new URL(request);
 if (url.origin !== ORIGIN || !(url.pathname === '/version.json' || /^\/data\/[a-f0-9]{64}\//.test(url.pathname) || url.pathname.startsWith('/source-data/'))) throw new Error('Unexpected reader request');
 const file = path.resolve(dist, '.' + url.pathname);
 if (path.relative(dist, file).startsWith('..')) throw new Error('Invalid reader path');
 let bytes, status = 200;
 try { bytes = await readFile(file); } catch (error) { if (error.code !== 'ENOENT') throw error; status = 404; bytes = Buffer.alloc(0); }
 // Matches the deployed headers: raw-byte parts are octet-stream, everything else is JSON.
 const response = new Response(bytes, {status, headers:{'content-type':url.pathname.endsWith('.bin') ? 'application/octet-stream' : 'application/json; charset=utf-8'}});
 return {ok:response.ok,status:response.status,redirected:false,url:url.href,headers:response.headers,body:response.body};
}
async function main() {
 const version = JSON.parse(await readFile(path.join(dist,'version.json')));
 const store = createReleaseStore({indexedDB:memoryIndexedDB()});
 try {
  const runtime = {id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'};
  const releaseCoordinator = createReleaseCoordinator({store,fetchImpl:transport});
  const handler = createMessageHandler({runtime,releaseCoordinator});
  const sender = {id:runtime.id,frameId:0,tab:{id:1},url:'https://darktide.gameslantern.com/abilities',origin:'https://darktide.gameslantern.com'};
  runtime.sendMessage = request => new Promise(resolve => handler(request,sender,resolve));
  const selected = [undefined, ...version.game_releases.filter(row => row.game_version !== version.game_version).map(row => row.game_version)];
  for (const gameVersion of selected) {
   const client = createReleaseClient({runtime}); let result; const details=[];
   for (const domain of ['skills','blessings','weapons']) {
    result = await client.initialize(domain, gameVersion === undefined ? {} : {gameVersion});
    if (result.status !== 'ready') throw new Error(`Reader initialization failed: ${gameVersion ?? 'default'} ${domain} ${result.reason} ${result.updateStatus}`);
    if (result.manifest.source.commit !== expectedCommit) throw new Error('Source commit mismatch');
    const first = result.index.items[0];
    if (first) { await client.getFile(first.path); details.push(first.path); }
   }
   console.log(JSON.stringify({gameVersion:result.identity.gameVersion,revision:result.dataRevision,details}));
  }
  // --snapshot: also run the full snapshot download, which reads the raw /source-data/ mirror
  // (blessings, terms, legacy weapons) through its transport manifests. It needs real Source-Data.
  if (!checkSnapshot) return;
  const currentBytes = await readFile(path.join(dist,'source-data/current.json'));
  const snapshot = await downloadSnapshot({fetchImpl:transport,currentBytes:new Uint8Array(currentBytes)});
  console.log(JSON.stringify({snapshot:snapshot.identity.gameVersion,bytes:Object.fromEntries(Object.entries(snapshot.files).map(([k,v])=>[k,v.length]))}));
 } finally { store.close(); }
}
await main();
