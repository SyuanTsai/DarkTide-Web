// Direct Source-Data consumer. Retained W02 clients remain available separately.
import { WEAPONS_INDEX_PATH, assertWeaponSeriesItems, weaponSeriesIndex } from './source-weapon-series.mjs';
import { joinParts, partLayout } from './byte-parts.mjs';
export const MAX_SOURCE_MANIFEST_BYTES = 512 * 1024;
const hash = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
const jsonBytes = value => new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n');
export const isSourceDomainPath = path => typeof path === 'string' && /^domains\/[A-Za-z0-9_./-]+\.json$/.test(path) && !path.split('/').some(segment => !segment || segment === '.' || segment === '..');
function skillShardRows(files, index) {
  if (!Array.isArray(index?.items)) throw new Error('Invalid index shard');
  const rows = new Map(files.filter(row => row.kind === 'skill').map(row => [row.path, row]));
  const ids = new Set();
  const paths = new Set();
  for (const item of index.items) {
    const { id, path } = item ?? {};
    if (typeof id !== 'string' || !id || ids.has(id) || paths.has(path) || !rows.has(path)) {
      throw new Error('Invalid index shard');
    }
    ids.add(id);
    paths.add(path);
  }
  if (paths.size !== rows.size) throw new Error('Invalid index shard');
  return rows;
}

export function createSourceClient({ build, fetchImpl = globalThis.fetch.bind(globalThis) }) {
  const cache = new Map();
  const fetchBytes = async (path, limit, contentType = /^application\/json(?:;|$)/i) => {
    if (!path.startsWith('/data/') || path.split('/').includes('..') || path.includes('\\')) throw new Error('Invalid source data path');
    const response = await fetchImpl(path, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!response.ok || !contentType.test(response.headers.get('content-type') ?? '')) throw new Error(`Source data unavailable: ${path}`);
    const reader = response.body.getReader(); const chunks = []; let size = 0;
    try { while (true) { const {value,done} = await reader.read(); if (done) break; size += value.length; if (size > limit) throw new Error('Source data exceeds byte limit'); chunks.push(value); } }
    catch (error) { await reader.cancel(); throw error; } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size); let offset=0; for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return bytes;
  };
  const decode = async (bytes, expected) => {
    if (await hash(bytes) !== expected) throw new Error('Source data hash mismatch');
    return { bytes, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
  };
  const read = async (path, expected, limit) => decode(await fetchBytes(path, limit), expected);
  // A descriptor with partBytes is served as raw-byte parts; fetch all, then verify the whole document.
  const readParts = async (base, file) => {
    const chunks = await Promise.all(partLayout(file.path, file.sizeBytes, file.partBytes).map(async part => {
      const bytes = await fetchBytes(base + part.path, part.sizeBytes, /^application\/octet-stream(?:;|$)/i);
      if (bytes.length !== part.sizeBytes) throw new Error('Source domain part size mismatch');
      return bytes;
    }));
    return decode(joinParts(chunks, file.sizeBytes), file.sha256);
  };
  return { async load({ pathname = '/', search = '', force = false } = {}) {
    const requested = new URLSearchParams(search).get('version') ?? build.game_version;
    const pointer = build.game_releases.find(p=>p.game_version === requested);
    if (!pointer) throw new Error('Unknown source data version');
    if (force) cache.delete(requested);
    if (!cache.has(requested)) cache.set(requested, (async () => {
      const { value: manifest } = await read(pointer.manifest_path, pointer.manifest_sha256, MAX_SOURCE_MANIFEST_BYTES);
      const { dataRevision, ...material } = manifest;
      if (manifest.schemaVersion !== '3.1.0' || dataRevision !== pointer.data_revision || manifest.gameVersion !== requested || await hash(jsonBytes(material)) !== dataRevision) throw new Error('Invalid source manifest');
      const paths = new Set();
      for (const file of manifest.files) {
        if (!isSourceDomainPath(file.path) || paths.has(file.path) || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1 || file.sizeBytes > 16 * 1024 * 1024) throw new Error('Invalid source domain descriptor');
        if (Object.hasOwn(file, 'partBytes') && (!Number.isSafeInteger(file.partBytes) || file.partBytes < 1 || file.sizeBytes <= file.partBytes)) throw new Error('Invalid source domain descriptor');
        paths.add(file.path);
      }
      return { manifest, loaded: new Map() };
    })().catch(error=>{cache.delete(requested);throw error;}));
    const release = await cache.get(requested);
    const { manifest, loaded } = release;
    const selected = new Map();
    const load = async file => {
      if (!file) return null;
      if (selected.has(file.path)) return selected.get(file.path).document;
      if (!loaded.has(file.path)) loaded.set(file.path, (async()=>{
        const result = Object.hasOwn(file, 'partBytes')
          ? await readParts(`/data/${manifest.dataRevision}/`, file)
          : await read(`/data/${manifest.dataRevision}/${file.path}`,file.sha256,file.sizeBytes);
        if(result.bytes.length!==file.sizeBytes)throw new Error('Source domain size mismatch');
        return result.value;
      })().catch(error=>{loaded.delete(file.path);throw error;}));
      const document=await loaded.get(file.path);selected.set(file.path,{kind:file.kind,document});
      for(const dependency of file.dependencies ?? []) {
        const row=manifest.files.find(f=>f.path===dependency);if(!row)throw new Error('Missing source dependency');
        if (row.kind === 'skill') throw new Error('Invalid index shard');
        await load(row);
      }
      return document;
    };
    const kind = pathname.split('/')[1];
    const query=new URLSearchParams(search);
    const kinds = {skills:['skills-index','terms','term-rules','skill-presentation'],terms:['terms','term-rules'],weapons:['weapons-index','icon-presentation',...(query.has('family')||query.has('id')?['blessings-index']:[])],blessings:['blessings-index','icon-presentation'],'game-changes':['game-changes'],announcements:['announcements'],mechanics:['entities-index']}[kind] ?? [];
    for(const name of kinds)await load(manifest.files.find(f=>f.kind===name));
    // Home artwork is an enhancement, not a dependency of navigation.
    // Only existing version-verified index/presentation documents are eligible;
    // never request a detail shard or a monolith to decorate the homepage.
    if (kind === '') {
      let remaining = 512 * 1024;
      for (const names of [['weapons-index', 'blessings-index', 'icon-presentation'], ['skills-index', 'skill-presentation']]) {
        const rows = names.map(name => manifest.files.find(file => file.kind === name));
        if (rows.some(row => !row || row.dependencies?.length)) continue;
        const size = rows.reduce((total, row) => total + row.sizeBytes, 0);
        if (size > remaining) continue;
        remaining -= size;
        await Promise.allSettled(rows.map(load));
      }
    }

    // Entity detail: exactly one shard named by the verified entities index.
    if (kind === 'mechanics' && query.has('id')) {
      const index = selected.get('domains/entities-index.json')?.document;
      const category = pathname.split('/')[2];
      const item = (index?.items ?? []).find(row => row.id === query.get('id') && row.category === category);
      if (item) {
        const row = manifest.files.find(file => file.path === item.path);
        if (!row || row.kind !== 'entity') throw new Error('Invalid index shard');
        const document = await load(row);
        if (document?.category !== category || !Array.isArray(document.items) || document.items.length !== 1 || document.items[0]?.id !== item.id) throw new Error('Invalid index shard');
      }
    }
    const weaponIndex = kind === 'weapons' ? selected.get(WEAPONS_INDEX_PATH)?.document : null;
    if (weaponIndex?.schemaVersion === '1.0.0') {
      release.weaponSeriesMapping ??= weaponSeriesIndex(manifest.files, weaponIndex, requested);
      const { rows, byId, byModel, byPath } = release.weaponSeriesMapping;
      const item = query.has('id') ? byId.get(query.get('id')) : byModel.get(query.get('family'));
      if (item) {
        const document = await load(rows.get(item.path));
        assertWeaponSeriesItems(document, byPath.get(item.path), requested);
      }
    } else if (kind === 'weapons' && !query.has('id') && !query.has('family')) {
      await load(manifest.files.find(row => row.kind === 'weapon-families'));
    }
    const shardKind = { skills: 'skill', weapons: 'weapon-family', blessings: 'blessing' }[kind];
    if (shardKind && weaponIndex?.schemaVersion !== '1.0.0') {
      const index=selected.get(`domains/${kind}-index.json`)?.document;
      let skillRows;
      if (kind === 'skills') {
        release.skillShardMapping ??= Promise.resolve().then(() => skillShardRows(manifest.files, index));
        skillRows = await release.skillShardMapping;
      }
      const items=(index?.items ?? []).filter(item=>query.has('id')
        ? item.id===query.get('id')
        : kind==='weapons'&&query.has('family')&&item.family===query.get('family'));
      for (const item of items) {
        const row = skillRows ? skillRows.get(item.path) : manifest.files.find(f => f.path === item.path);
        if (!row || row.kind !== shardKind) throw new Error('Invalid index shard');
        const document = await load(row);
        if (kind === 'skills' && (!Array.isArray(document?.items) || document.items.length !== 1 || document.items[0]?.id !== query.get('id'))) {
          throw new Error('Invalid index shard');
        }
      }
    }
    return { status:'ready',sourceData:true,pointer,manifest,domains:[...selected.values()],versions:build.game_releases,fixtureOnly:build.package_kind==='fixture' };
  } };
}
