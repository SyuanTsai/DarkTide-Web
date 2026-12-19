import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENTITY_CATEGORIES, loadSourceData } from '../src/build/source-data.mjs';
import { buildSiteData, entitySummary, ENTITIES_INDEX_PATH, MAX_ENTITY_DOCUMENT_BYTES, validateEntityShardMapping } from '../src/build/site-data.mjs';
import { buildSourceSite } from '../src/build/build.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { renderSharedPage } from '../web/shared-render.mjs';
import { ENTITY_CATEGORY_LABELS, ENTITY_UNRESOLVED_TEXT, entityValueText } from '../web/source-entities.mjs';
import { Element, allNodes } from './wp8c-helper.mjs';

const fixture = fileURLToPath(new URL('./fixtures/source-data-1.3/', import.meta.url));
const repo = fileURLToPath(new URL('../', import.meta.url));
const categories = Object.keys(ENTITY_CATEGORIES);

async function copyFixture() {
  const root = await mkdtemp(path.join(repo, '.syp945-test-'));
  await cp(fixture, root, { recursive: true });
  return root;
}
const readJson = async (root, relative) => JSON.parse(await readFile(path.join(root, relative), 'utf8'));
const writeJson = (root, relative, value) => writeFile(path.join(root, relative), JSON.stringify(value));

// Scenario: A 1.2.0 version and a 1.3.0 version are published together.
// Purpose: Load all 11 entity files for 1.3.0 only and keep the 1.2.0 version unchanged.
test('UnitT10_schema130_loads_entity_files_only_for_130_versions', async () => {
  const source = await loadSourceData({ directory: fixture, fixture: true });
  assert.equal(source.current.schemaVersion, '1.3.0');
  assert.equal(source.dataByVersion['0.0.0'].skills.schemaVersion, '1.2.0');
  assert.equal(source.dataByVersion['0.0.0'].entities, undefined);
  const entities = source.dataByVersion['0.0.1'].entities;
  assert.deepEqual(Object.keys(entities), categories);
  for (const category of categories) {
    assert.equal(entities[category].category, category);
    assert.ok(entities[category].items.length >= 1, category);
    assert.ok(entities[category].items.every(item => item.id.startsWith(`darktide:${ENTITY_CATEGORIES[category]}:`)));
  }
});

// Scenario: Entity files are missing, mixed with another schema version, or malformed.
// Purpose: Reject the whole Source-Data input instead of publishing partial or mixed data.
test('UnitT20_schema130_rejects_missing_mixed_or_invalid_entity_files', async () => {
  const root = await copyFixture();
  const load = () => loadSourceData({ directory: root, fixture: true });
  try {
    const perks = 'data/0.0.1/perks.json';
    const original = await readJson(root, perks);
    await unlink(path.join(root, perks));
    await assert.rejects(load(), /0\.0\.1\/perks\.json missing/);
    await writeJson(root, perks, { ...original, schemaVersion: '1.2.0' });
    await assert.rejects(load(), /perks\.json unsupported schemaVersion 1\.2\.0/);
    const skills = await readJson(root, 'data/0.0.1/skills.json');
    await writeJson(root, perks, original);
    await writeJson(root, 'data/0.0.1/skills.json', { ...skills, schemaVersion: '1.2.0' });
    await assert.rejects(load(), /0\.0\.1 (files disagree|current schemaVersion mismatch)/);
    await writeJson(root, 'data/0.0.1/skills.json', skills);
    await writeJson(root, perks, { ...original, textBatch: 'other-batch' });
    await assert.rejects(load(), /0\.0\.1 files disagree/);
    await writeJson(root, 'data/0.0.0/perks.json', { ...original, gameVersion: '0.0.0' });
    await assert.rejects(load(), /0\.0\.0\/perks\.json requires schemaVersion 1\.3\.0/);
    await unlink(path.join(root, 'data/0.0.0/perks.json'));
    const invalid = [
      [file => { file.items[0].values.fields.tier_count = { value: null, unknown: 'NOT_VERIFIED' }; }, /values\.fields\.tier_count invalid/],
      [file => { file.items[0].values.fields.tier_count.unit = 'furlongs'; }, /values\.fields\.tier_count invalid/],
      [file => { file.items[0].explanation.effect = ''; }, /explanation invalid/],
      [file => { file.items[0].errata = [{}]; }, /errata invalid/],
      // Text errata need the entity's own official text to quote.
      [file => { file.items[0].errata = [{ kind: 'text', locale: 'en', official: 'a', corrected: 'b', sources: [{ path: 'scripts/x.lua', line: 1 }] }]; }, /errata invalid/],
      [file => { file.items[0].official = { en: null, zh: null }; }, /official invalid/],
      [file => { file.items[0].id = 'darktide:stimm:example_block_cost'; }, /invalid id/],
      [file => { file.items.reverse(); }, /sorted by id/],
      [file => { file.items[0].source.commit = 'f'.repeat(40); }, /source invalid/],
    ];
    for (const [mutate, pattern] of invalid) {
      const copy = structuredClone(original); mutate(copy); await writeJson(root, perks, copy);
      await assert.rejects(load(), pattern);
    }
    // A text erratum quoting the entity's official description is accepted.
    const withErrata = structuredClone(original);
    withErrata.items[0].official = { en: 'Extra barrels.', zh: '額外爆桶。' };
    withErrata.items[0].errata = [{ kind: 'text', locale: 'zh', official: '額外爆桶。', corrected: '覆寫取消空桶。', sources: [{ path: 'scripts/x.lua', line: 1 }] }];
    await writeJson(root, perks, withErrata);
    assert.deepEqual((await load()).dataByVersion['0.0.1'].entities.perks.items[0].errata, withErrata.items[0].errata);
    // An entity text erratum may be marked as an unverified community claim; no other value is allowed.
    withErrata.items[0].errata[0].verification = 'unverified';
    await writeJson(root, perks, withErrata);
    assert.equal((await load()).dataByVersion['0.0.1'].entities.perks.items[0].errata[0].verification, 'unverified');
    withErrata.items[0].errata[0].verification = 'verified';
    await writeJson(root, perks, withErrata);
    await assert.rejects(load(), /errata invalid/);
    await writeJson(root, perks, original);
    assert.ok((await load()).dataByVersion['0.0.1'].entities);
  } finally { await rm(root, { recursive: true, force: true }); }
});

// Scenario: Build the site data for the mixed fixture.
// Purpose: Publish one entities index and one bounded shard per entity, only for the 1.3.0 version.
test('UnitT30_site_data_publishes_entity_index_and_one_shard_per_item', async () => {
  const source = await loadSourceData({ directory: fixture, fixture: true });
  const bundle = buildSiteData({ source });
  const manifests = new Map(bundle.pointers.map(pointer => [pointer.game_version, JSON.parse(bundle.files.get(pointer.manifest_path.slice(1)))]));
  assert.equal(manifests.get('0.0.0').files.some(row => row.kind === 'entities-index' || row.kind === 'entity'), false);
  const manifest = manifests.get('0.0.1');
  const read = relative => JSON.parse(bundle.files.get(`data/${manifest.dataRevision}/${relative}`));
  const index = read(ENTITIES_INDEX_PATH);
  const total = categories.reduce((sum, category) => sum + source.dataByVersion['0.0.1'].entities[category].items.length, 0);
  assert.deepEqual(index.categories.map(row => row.category), categories);
  assert.equal(index.dataSchemaVersion, '1.3.0');
  assert.equal(index.items.length, total);
  assert.equal(manifest.files.filter(row => row.kind === 'entity').length, total);
  for (const row of manifest.files.filter(row => row.kind === 'entity' || row.kind === 'entities-index')) {
    assert.ok(row.sizeBytes <= MAX_ENTITY_DOCUMENT_BYTES, row.path);
    assert.deepEqual(row.dependencies, []);
  }
  for (const item of index.items) {
    const shard = read(item.path);
    const original = source.dataByVersion['0.0.1'].entities[item.category];
    assert.deepEqual(shard.items, [original.items.find(row => row.id === item.id)]);
    assert.deepEqual({ ...shard, items: undefined }, { ...original, items: undefined });
    assert.equal(item.effect, shard.items[0].official?.zh ?? shard.items[0].explanation.effect);
    assert.match(item.path, new RegExp(`^domains/entities/${item.category}/[A-Za-z0-9._-]+-[a-f0-9]{16}\\.json$`));
  }
  assert.doesNotThrow(() => validateEntityShardMapping(manifest.files, read));
  const tampered = structuredClone(index); tampered.items[0].effect = '改過的效果';
  assert.throws(() => validateEntityShardMapping(manifest.files, relative => relative === ENTITIES_INDEX_PATH ? tampered : read(relative)), /Invalid entity shard contents/);
  assert.throws(() => validateEntityShardMapping(manifest.files.filter(row => row.path !== index.items[0].path), read), /Invalid entity shard path/);
  assert.equal([...bundle.files.keys()].some(name => /^source-data\/[^/]+\/(perks|stimms|enemies)\./.test(name)), false, 'entity categories are published only as /data/ domains');
});

// Scenario: The browser opens the mechanics list and then one entity.
// Purpose: The list reads only the index and the detail reads only the selected shard.
test('UnitT40_client_reads_index_for_lists_and_one_shard_for_detail', async () => {
  const source = await loadSourceData({ directory: fixture, fixture: true });
  const bundle = buildSiteData({ source });
  const paths = [];
  const client = createSourceClient({ build: { source_data: true, game_version: '0.0.1', game_releases: bundle.pointers }, fetchImpl: async url => {
    paths.push(url); return new Response(bundle.files.get(url.slice(1)), { headers: { 'content-type': 'application/json' } });
  } });
  const list = await client.load({ pathname: '/mechanics/perks/' });
  assert.deepEqual(list.domains.map(row => row.kind), ['entities-index']);
  const id = 'darktide:perk:example_block_cost';
  paths.length = 0;
  const detail = await client.load({ pathname: '/mechanics/perks/', search: `?id=${encodeURIComponent(id)}` });
  assert.deepEqual(detail.domains.map(row => row.kind), ['entities-index', 'entity']);
  assert.equal(paths.length, 1);
  assert.match(paths[0], /\/domains\/entities\/perks\//);
  const wrongCategory = await client.load({ pathname: '/mechanics/stimms/', search: `?id=${encodeURIComponent(id)}` });
  assert.deepEqual(wrongCategory.domains.map(row => row.kind), ['entities-index']);
  const older = await client.load({ pathname: '/mechanics/', search: '?version=0.0.0' });
  assert.deepEqual(older.domains, []);
});

function render(pathAndQuery, domains, gameVersion = '0.0.1') {
  const old = globalThis.document;
  const head = new Element('head');
  globalThis.document = { head, title: '', createElement: tag => new Element(tag), createElementNS: (_ns, tag) => new Element(tag), querySelector: () => null, querySelectorAll: () => [] };
  const oldWindow = globalThis.window;
  const url = new URL(pathAndQuery, 'https://example.test');
  globalThis.window = { location: url, history: { replaceState() {} } };
  const main = new Element('main');
  try {
    renderSharedPage({ main, buildMeta: new Element('p'), url, result: { sourceData: true, manifest: { gameVersion, dataRevision: 'a'.repeat(64), files: [] }, versions: [{ game_version: '0.0.0' }, { game_version: '0.0.1' }], domains } });
  } finally { globalThis.document = old; globalThis.window = oldWindow; }
  return main;
}
async function builtDomains() {
  const source = await loadSourceData({ directory: fixture, fixture: true });
  const bundle = buildSiteData({ source });
  const pointer = bundle.pointers.find(row => row.game_version === '0.0.1');
  const manifest = JSON.parse(bundle.files.get(pointer.manifest_path.slice(1)));
  const read = relative => JSON.parse(bundle.files.get(`data/${manifest.dataRevision}/${relative}`));
  return { index: read(ENTITIES_INDEX_PATH), read };
}
const find = (root, predicate) => allNodes(root).filter(predicate);
const byClass = (root, name) => find(root, x => (x.className ?? '').split(' ').includes(name));

// Scenario: Open the mechanics hub, a category list and a search query.
// Purpose: Show all 11 categories with counts, list names and short effects, and filter by name.
test('UnitT50_render_hub_and_list_with_search', async () => {
  const { index } = await builtDomains();
  const hub = render('/mechanics/?version=0.0.1', [{ kind: 'entities-index', document: index }]);
  const cards = find(hub, x => x.dataset.entityCategory);
  assert.deepEqual(cards.map(x => x.dataset.entityCategory).sort(), [...categories].sort());
  assert.ok(cards.every(card => new URL(card.href, 'https://example.test').searchParams.get('version') === '0.0.1'));
  assert.match(hub.textContent, /珍品特長2 項/);
  const list = render('/mechanics/perks/?q=toughness', [{ kind: 'entities-index', document: index }]);
  const entries = byClass(list, 'source-entity-entry');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map(x => x.hidden), [true, false]);
  assert.ok(entries.every(row => find(row, x => x.tagName === 'a' && x.href.includes('?id=darktide%3Aperk%3A')).length === 1));
  assert.match(entries[0].textContent, /example_block_cost/);
  assert.match(entries[0].textContent, /格擋消耗耐力降低6%。/);
  assert.equal(find(list, x => x.tagName === 'input' && x.name === 'q')[0].value, 'toughness');
  const current = find(list, x => x.attributes?.['aria-current'] === 'page');
  assert.deepEqual(current.map(x => x.textContent), ['0.0.1', ENTITY_CATEGORY_LABELS.perks], 'version and category navigation mark the current page');
});

// Scenario: Open entity details with official and internal names, units and unresolved values.
// Purpose: Show explanation sections, a labelled values table and source file:line references.
test('UnitT60_render_detail_values_unknowns_and_sources', async () => {
  const { index, read } = await builtDomains();
  const domainFor = id => [{ kind: 'entities-index', document: index }, { kind: 'entity', document: read(index.items.find(item => item.id === id).path) }];
  const stimmId = 'darktide:stimm:example_concentration';
  const page = render(`/mechanics/stimms/?id=${encodeURIComponent(stimmId)}&version=0.0.1`, domainFor(stimmId));
  const h1 = find(page, x => x.tagName === 'h1');
  assert.deepEqual(h1.map(x => x.textContent), ['專注興奮劑']);
  assert.match(page.textContent, /Concentration Stimm/);
  assert.deepEqual(find(page, x => x.dataset.section).map(x => x.dataset.section), ['effect', 'conditions', 'notes']);
  const rows = find(page, x => x.tagName === 'tr' && x.dataset.field);
  const cell = field => rows.find(row => row.dataset.field === field).childNodes[1];
  assert.equal(cell('duration').textContent, '15（秒）');
  assert.equal(cell('stackable').textContent, '否');
  assert.equal(cell('cooldown').textContent, `${ENTITY_UNRESOLVED_TEXT}（動態數值・DYNAMIC_VALUE）`);
  assert.equal(cell('cooldown').dataset.unknown, 'DYNAMIC_VALUE');
  assert.match(page.textContent, /scripts\/settings\/example\/stimms\.lua:12/);
  const perkId = 'darktide:perk:example_block_cost';
  const perk = render(`/mechanics/perks/?id=${encodeURIComponent(perkId)}`, domainFor(perkId));
  assert.match(perk.textContent, /內部名稱 example_block_cost/);
  assert.match(perk.textContent, /遊戲沒有提供正式名稱/);
  const perkRows = find(perk, x => x.tagName === 'tr' && x.dataset.field);
  assert.equal(perkRows.find(row => row.dataset.field === 'block_cost_display').childNodes[1].textContent, '6、8 %');
  assert.match(perk.textContent, /gadget_traits\/example\.lua:795/);
  assert.match(perk.textContent, /gadget_traits\/example\.lua:808/);
  for (const [reason, label] of [['NOT_FOUND', '來源找不到定義'], ['RUNTIME_REFERENCE', '執行時參照'], ['FUNCTION_GENERATED', '由函式產生'], ['CONDITIONAL_EXPRESSION', '條件運算式']]) {
    assert.equal(entityValueText({ value: null, unknown: reason }), `${ENTITY_UNRESOLVED_TEXT}（${label}・${reason}）`);
  }
  assert.equal(entityValueText({ value: [null, 30], unit: 'meters' }), `${ENTITY_UNRESOLVED_TEXT}、30（公尺）`);
});

// Scenario: Items with and without the game's own Chinese description are summarised for the list.
// Purpose: Use official.zh as the list summary when present, otherwise the explanation effect; never English.
test('UnitT55_list_summary_prefers_official_chinese_description', () => {
  const explanation = { effect: '說明效果。', conditions: '', calculation: '', notes: '', extra: '' };
  assert.equal(entitySummary({ explanation, official: { en: 'Hunting Grounds.', zh: '狩獵場。' } }), '狩獵場。');
  assert.equal(entitySummary({ explanation, official: { en: 'Hunting Grounds.', zh: null } }), '說明效果。');
  assert.equal(entitySummary({ explanation }), '說明效果。');
});

// Scenario: Open an enemy detail whose values use raw field names, armor and tag enums and breed keys.
// Purpose: Show glossary or official Chinese labels where the project has them and keep every raw key visible.
test('UnitT62_render_detail_labels_fields_and_enums_with_raw_keys', async () => {
  const { index, read } = await builtDomains();
  const enemyId = 'darktide:enemy:example_hound';
  const shard = structuredClone(read(index.items.find(item => item.id === enemyId).path));
  shard.items[0].values.fields = {
    health: { value: 700, unit: 'points' },
    armor_type: { value: 'super_armor' },
    head_armor_override: { value: ['disgustingly_resilient', 'player'] },
    toughness_armor_type: { value: 'void_shield' },
    tags: { value: ['elite', 'witch'] },
    required_breeds: { value: ['example_hound', 'unknown_breed'] },
    melee_lower_left_arm_damage_multiplier: { value: 0.7, unit: 'multiplier' },
  };
  const page = render(`/mechanics/enemies/?id=${encodeURIComponent(enemyId)}`, [{ kind: 'entities-index', document: index }, { kind: 'entity', document: shard }]);
  const rows = find(page, x => x.tagName === 'tr' && x.dataset.field);
  const row = field => rows.find(r => r.dataset.field === field);
  const text = (field, column) => row(field).childNodes[column].textContent;
  assert.equal(text('health', 0), '生命值health');
  assert.equal(text('health', 1), '700（點）');
  assert.equal(text('armor_type', 1), '甲殼護甲super_armor');
  assert.equal(text('head_armor_override', 1), '被感染disgustingly_resilient、player');
  assert.equal(text('toughness_armor_type', 1), 'void_shield');
  assert.equal(text('tags', 1), '精英elite、witch');
  assert.equal(text('required_breeds', 1), '裝甲瘟疫獵犬example_hound、unknown_breed');
  assert.equal(text('melee_lower_left_arm_damage_multiplier', 0), 'melee_lower_left_arm_damage_multiplier');
  assert.equal(text('melee_lower_left_arm_damage_multiplier', 1), '0.7（倍率）');
  const raw = byClass(page, 'source-entity-raw').map(x => x.textContent);
  assert.deepEqual(raw, ['health', 'super_armor', 'disgustingly_resilient', 'elite', 'example_hound']);
});

// Scenario: Open an entity detail whose zh and en text errata are marked unverified.
// Purpose: Show the 數值未經自動比對 badge next to each unverified correction and not on verified ones.
test('UnitT65_render_detail_marks_unverified_errata', async () => {
  const { index, read } = await builtDomains();
  const perkId = 'darktide:perk:example_block_cost';
  const shard = structuredClone(read(index.items.find(item => item.id === perkId).path));
  const sources = [{ path: 'scripts/x.lua', line: 1 }];
  shard.items[0].errata = [
    { kind: 'text', locale: 'zh', official: 'a', corrected: '社群修正。', sources, verification: 'unverified' },
    { kind: 'text', locale: 'zh', official: 'b', corrected: '原始碼修正。', sources },
    { kind: 'text', locale: 'en', official: 'c', corrected: 'Community fix.', sources, verification: 'unverified' },
  ];
  const page = render(`/mechanics/perks/?id=${encodeURIComponent(perkId)}`, [{ kind: 'entities-index', document: index }, { kind: 'entity', document: shard }]);
  const rows = byClass(page, 'source-erratum-text');
  assert.deepEqual(rows.map(x => x.textContent), ['社群修正。數值未經自動比對', '原始碼修正。']);
  const badges = byClass(page, 'source-erratum-badge');
  assert.deepEqual(badges.map(x => x.textContent), ['數值未經自動比對', '數值未經自動比對']);
  assert.match(find(page, x => x.tagName === 'details').at(-1).textContent, /英文勘誤Community fix\.數值未經自動比對/);
});

// Scenario: An older version without entity data, an unknown category and a mismatched id are opened.
// Purpose: Never show an empty category page; show a clear no-data state or the not-found page.
test('UnitT70_render_empty_and_not_found_states', async () => {
  const { index } = await builtDomains();
  for (const route of ['/mechanics/?version=0.0.0', '/mechanics/perks/?version=0.0.0']) {
    const page = render(route, [], '0.0.0');
    assert.equal(byClass(page, 'source-entities-empty').length, 1, route);
    assert.match(page.textContent, /此版本沒有遊戲機制資料/);
    assert.equal(byClass(page, 'source-entity-entry').length, 0);
  }
  for (const route of ['/mechanics/unknown/', '/mechanics/perks/extra/', '/mechanics/stimms/?id=darktide%3Aperk%3Aexample_block_cost', '/mechanics/?id=x']) {
    const page = render(route, [{ kind: 'entities-index', document: index }]);
    assert.deepEqual(find(page, x => x.tagName === 'h1').map(x => x.textContent), ['找不到'], route);
  }
});

// Scenario: Build the complete static site from the mixed fixture.
// Purpose: The package verifies, routes /mechanics/ as a document and keeps every entity file at most 512 KiB.
test('InterT80_full_build_verifies_entity_domains_and_routes', async () => {
  const root = await copyFixture();
  try {
    for (const name of ['web', 'content/history', 'content/authoring/v2', 'content/reference']) await cp(path.join(repo, name), path.join(root, name), { recursive: true });
    await buildSourceSite({ root, sourceData: root, fixture: true });
    const dist = path.join(root, 'dist');
    assert.match(await readFile(path.join(dist, '_redirects'), 'utf8'), /^\/mechanics\/\* \/ 200$/m);
    assert.match(await readFile(path.join(dist, '_headers'), 'utf8'), /^\/mechanics\/\*\n {2}Cache-Control: no-cache, must-revalidate$/m);
    assert.match(await readFile(path.join(dist, 'index.html'), 'utf8'), /<a href="\/mechanics\/">遊戲機制<\/a>/);
    const version = JSON.parse(await readFile(path.join(dist, 'version.json'), 'utf8'));
    const current = version.game_releases.find(row => row.game_version === '0.0.1');
    const directory = path.join(dist, 'data', current.data_revision, 'domains', 'entities');
    let count = 0;
    for (const category of await readdir(directory)) {
      for (const name of await readdir(path.join(directory, category))) {
        count++;
        assert.ok((await stat(path.join(directory, category, name))).size <= MAX_ENTITY_DOCUMENT_BYTES);
      }
    }
    assert.equal(count, 12);
  } finally { await rm(root, { recursive: true, force: true }); }
});
