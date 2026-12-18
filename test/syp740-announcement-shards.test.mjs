import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadAnnouncements } from '../src/build/announcements.mjs';
import { announcementShardPaths, buildSiteData, validateAnnouncementShardMapping } from '../src/build/site-data.mjs';
import { loadSourceData } from '../src/build/source-data.mjs';
import { sourceManifestUsageWarning, SOURCE_MANIFEST_WARNING_RATIO } from '../src/build/verify.mjs';
import { createSourceClient, MAX_SOURCE_MANIFEST_BYTES } from '../web/source-client.mjs';
import { ANNOUNCEMENTS_INDEX_PATH, announcementShardRows, projectAnnouncementIndexItem } from '../web/source-announcements.mjs';
import { renderSharedPage } from '../web/shared-render.mjs';
import { allNodes, Element } from './wp8c-helper.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/source-data/', import.meta.url));

// The published announcements plus one untitled site post, to cover the heading fallback.
async function announcements() {
  const result = await loadAnnouncements(root);
  const [first] = result.items;
  result.items.push({ ...structuredClone(first), announcementId: 'site:darktide:announcement:2099-01-01-untitled', scope: 'site',
    title: undefined, source: { kind: 'site-owner', locator: 'site', sha256: 'a'.repeat(64) },
    blocks: [{ blockId: 'h', kind: 'heading', level: 2, text: '未命名公告標題' }, { blockId: 'p', kind: 'paragraph', text: '內容' }], assets: [] });
  return result;
}

async function build() {
  const source = await loadSourceData({ directory: fixture, fixture: true });
  const input = await announcements();
  const bundle = buildSiteData({ source, announcements: input });
  const manifest = JSON.parse(bundle.files.get(bundle.current.manifest_path.slice(1)));
  const read = path => JSON.parse(bundle.files.get('data/' + bundle.current.data_revision + '/' + path));
  return { ...bundle, input, manifest, read };
}

function client(files, pointer, requests) {
  return createSourceClient({
    build: { game_version: pointer.game_version, game_releases: [pointer] },
    fetchImpl: async url => {
      requests.push(url);
      return new Response(files.get(url.slice(1)), { headers: { 'content-type': 'application/json' } });
    },
  });
}

// Scenario: Build the published announcements with the fixture source data.
// Purpose: Emit one index and one shard per announcement, never the retired monolith.
test('UnitT10_build_emits_an_announcement_index_and_one_shard_per_announcement', async () => {
  const { input, manifest, read } = await build();
  assert.ok(!manifest.files.some(row => row.kind === 'announcements' || row.path === 'domains/announcements.json'));
  assert.deepEqual(manifest.files.filter(row => row.kind === 'announcements-index').map(row => row.path), [ANNOUNCEMENTS_INDEX_PATH]);
  const shards = manifest.files.filter(row => row.kind === 'announcement');
  assert.equal(shards.length, input.items.length);
  const paths = announcementShardPaths(input.items.map(item => item.announcementId));
  const index = read(ANNOUNCEMENTS_INDEX_PATH);
  assert.equal(index.category, 'announcements-index');
  assert.deepEqual(index.items, input.items.map(item => JSON.parse(JSON.stringify(projectAnnouncementIndexItem(item, paths.get(item.announcementId))))));
  for (const item of input.items) {
    const row = shards.find(shard => shard.path === paths.get(item.announcementId));
    assert.deepEqual(row.dependencies, []);
    assert.deepEqual(read(row.path), JSON.parse(JSON.stringify({ category: 'announcements', items: [item] })));
  }
  const untitled = index.items.find(item => item.announcementId.endsWith('untitled'));
  assert.equal(untitled.heading, '未命名公告標題');
  assert.ok(!Object.hasOwn(untitled, 'title'));
  assert.ok(index.items.filter(item => item !== untitled).every(item => typeof item.title === 'string' && !Object.hasOwn(item, 'heading')));
  assert.ok(index.items.every(item => !Object.hasOwn(item, 'blocks') && !Object.hasOwn(item, 'assets')));
  validateAnnouncementShardMapping(manifest.files, read);
});

// Scenario: Open the announcement list, a known ID, an unknown ID and an empty ID.
// Purpose: The list reads only the index; a known ID adds exactly its own shard.
test('UnitT20_client_fetches_an_announcement_shard_only_for_the_selected_id', async () => {
  const { files, current, input } = await build();
  const item = input.items[0];
  const shard = '/data/' + current.data_revision + '/' + announcementShardPaths([item.announcementId]).get(item.announcementId);
  for (const [search, expected] of [['', []], ['?id=unknown', []], ['?id=', []], ['?id=' + encodeURIComponent(item.announcementId), [shard]]]) {
    const requests = [];
    const result = await client(files, current, requests).load({ pathname: '/announcements/', search });
    assert.ok(result.domains.some(row => row.kind === 'announcements-index'), search);
    assert.ok(requests.includes('/data/' + current.data_revision + '/' + ANNOUNCEMENTS_INDEX_PATH), search);
    assert.ok(!requests.some(url => url.endsWith('/domains/announcements.json')), search);
    assert.deepEqual(requests.filter(url => url.includes('/domains/announcements/')), expected, search);
  }
});

// Scenario: Index and manifest rows are duplicated, unreferenced, mixed with the monolith, or point at a wrong shard.
// Purpose: Reject every non-bijective or mismatched split before rendering.
test('UnitT30_announcement_split_rejects_corrupt_indexes_and_shards', async () => {
  const { manifest, read } = await build();
  const index = read(ANNOUNCEMENTS_INDEX_PATH);
  const corrupt = mutate => { const copy = structuredClone(index); mutate(copy.items); return copy; };
  for (const [label, value] of [
    ['duplicate ID', corrupt(items => { items[1].announcementId = items[0].announcementId; })],
    ['duplicate path', corrupt(items => { items[1].path = items[0].path; })],
    ['unreferenced shard', corrupt(items => { items.pop(); })],
    ['wrong category', { ...index, category: 'announcements' }],
  ]) assert.throws(() => announcementShardRows(manifest.files, value), /Invalid announcement index/, label);
  for (const [label, rows] of [
    ['monolith', [...manifest.files, { kind: 'announcements', path: 'domains/announcements.json', sizeBytes: 1, sha256: 'a'.repeat(64), dependencies: [] }]],
    ['shard dependency', manifest.files.map(row => row.kind === 'announcement' ? { ...row, dependencies: [ANNOUNCEMENTS_INDEX_PATH] } : row)],
    ['wrong shard kind', manifest.files.map(row => row.kind === 'announcement' ? { ...row, kind: 'skill' } : row)],
  ]) assert.throws(() => announcementShardRows(rows, index), /Invalid announcement domain descriptor/, label);
  const [first, second] = index.items;
  assert.throws(() => validateAnnouncementShardMapping(manifest.files, path => path === first.path ? read(second.path) : read(path)),
    /Invalid announcement shard contents/);
  assert.throws(() => validateAnnouncementShardMapping(manifest.files, path => {
    const value = read(path);
    if (path === first.path) value.items[0].revision += 1;
    return value;
  }), /Invalid announcement shard contents/);
});

function render(domains, search = '') {
  const url = new URL('https://example.test/announcements/' + search);
  const previousDocument = globalThis.document;
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const createElement = tag => Object.assign(new Element(tag), { style: {} });
  globalThis.document = { head: createElement('head'), createElement, createElementNS: (_ns, tag) => createElement(tag),
    createTextNode: text => Object.assign(createElement('#text'), { textContent: text }),
    querySelector: () => null, querySelectorAll: () => [] };
  Object.defineProperty(globalThis, 'location', { configurable: true, value: url });
  try {
    const main = createElement('main');
    renderSharedPage({ main, url, buildMeta: createElement('p'), result: {
      sourceData: true, manifest: { gameVersion: '9.9.2', dataRevision: 'a'.repeat(64) }, versions: [], domains,
    } });
    return main;
  } finally {
    globalThis.document = previousDocument;
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    else delete globalThis.location;
  }
}

// Scenario: Render the list from the index alone, then a detail page with its shard, then an ID without a shard.
// Purpose: The list keeps titles, dates and revisions; only the selected shard renders article content.
test('UnitT40_render_lists_from_the_index_and_details_from_the_shard', async () => {
  const { manifest, read, input } = await build();
  const index = { kind: 'announcements-index', document: read(ANNOUNCEMENTS_INDEX_PATH) };
  const list = allNodes(render([index]));
  const entries = list.filter(node => node.classList?.contains('shared-announcement-entry'));
  assert.equal(entries.length, input.items.length);
  assert.ok(list.some(node => node.textContent === '未命名公告標題'));
  assert.ok(!list.some(node => node.classList?.contains('shared-announcement-content')));
  const item = input.items[0];
  const row = manifest.files.find(file => file.path === announcementShardPaths([item.announcementId]).get(item.announcementId));
  const search = '?id=' + encodeURIComponent(item.announcementId);
  const detail = allNodes(render([index, { kind: 'announcement', document: read(row.path) }], search));
  assert.ok(detail.some(node => node.classList?.contains('shared-announcement-content') && node.dataset.announcementId === item.announcementId));
  const missing = allNodes(render([index], search));
  assert.ok(missing.some(node => node.textContent === '公告未能確認'));
});

// Scenario: Manifest sizes at, just above and well below 85% of the shared limit.
// Purpose: Warn only above 85%, early enough to change the extension contract before the hard limit.
test('UnitT50_manifest_usage_warns_only_above_85_percent', () => {
  assert.equal(SOURCE_MANIFEST_WARNING_RATIO, 0.85);
  const limit = MAX_SOURCE_MANIFEST_BYTES;
  assert.equal(sourceManifestUsageWarning(364118), null);
  assert.equal(sourceManifestUsageWarning(Math.floor(limit * 0.85)), null);
  assert.match(sourceManifestUsageWarning(Math.floor(limit * 0.85) + 1), /^Source manifest uses 85\.0% \(445645\/524288 bytes\)/);
  assert.match(sourceManifestUsageWarning(limit), /100\.0%/);
});
