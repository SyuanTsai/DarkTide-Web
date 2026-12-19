import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { readOnlineSkills } from '../scripts/generate-legacy-urls.mjs';
import { verifySourceStaticFiles } from '../src/build/verify.mjs';
import { buildSourceSite } from '../src/build/build.mjs';
import { buildSiteData, boundedShardPaths, readDomainBytes } from '../src/build/site-data.mjs';
import { PART_BYTES, partLayout, splitIntoParts } from '../web/byte-parts.mjs';
import { loadSourceData } from '../src/build/source-data.mjs';
import { monitorOrigin } from '../src/operations/monitor.mjs';
import { jsonBytes, sha256 } from '../src/static/common.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { renderSharedPage } from '../web/shared-render.mjs';
import { allNodes, Element } from './wp8c-helper.mjs';
import { collectFiles, mixedSourceFixture, publicationFetch, transportOptions } from './syp391-fixture.mjs';

const fixture = fileURLToPath(new URL('./fixtures/source-data/', import.meta.url));
const loadFixture = () => loadSourceData({ directory: fixture, fixture: true });
const manifestFrom = (files, pointer) => JSON.parse(files.get(pointer.manifest_path.slice(1)));

function repinManifest(files, material) {
  const dataRevision = sha256(jsonBytes(material));
  const bytes = jsonBytes({ ...material, dataRevision });
  const manifest_path = '/data/' + dataRevision + '/manifest.json';
  files.set(manifest_path.slice(1), bytes);
  return { game_version: material.gameVersion, data_revision: dataRevision, manifest_path, manifest_sha256: sha256(bytes) };
}

// Scenario: Build both fixture versions, including optional skill fields that are present or omitted.
// Purpose: Pin the index projection, source order, full shard contents, and manifest bytes.
test('UnitT10_build_emits_one_index_and_one_verified_shard_per_skill', async () => {
  const source = await loadFixture();
  const changed = source.dataByVersion['9.9.2'].skills.items;
  changed.reverse();
  delete changed[0].values.nodeType;
  delete changed[0].explanation.effect;
  delete changed[0].official.zh;
  changed[1].explanation.effectOrigin = 'unofficial-translation';

  const { files, pointers } = buildSiteData({ source });
  for (const pointer of pointers) {
    const skills = source.dataByVersion[pointer.game_version].skills;
    const manifest = manifestFrom(files, pointer);
    const prefix = 'data/' + manifest.dataRevision + '/';
    assert.equal(manifest.schemaVersion, '3.1.0');
    assert.ok(!manifest.files.some(row => row.kind === 'skills'));
    assert.ok(!files.has(prefix + 'domains/skills.json'));
    assert.deepEqual(manifest.files.filter(row => row.kind === 'skills-index').map(row => row.path), ['domains/skills-index.json']);
    const shards = manifest.files.filter(row => row.kind === 'skill');
    assert.equal(shards.length, skills.items.length);
    const shardPaths = boundedShardPaths('skills', skills.items.map(item => item.id));
    const index = JSON.parse(files.get(prefix + 'domains/skills-index.json'));
    assert.deepEqual(index, {
      gameVersion: pointer.game_version, category: 'skills-index', schemaVersion: skills.schemaVersion,
      items: skills.items.map(item => ({
        id: item.id, key: item.key, name: item.name, sourceNameKey: item.source?.text?.keys?.name ?? null, official: { zh: item.official.zh ?? null },
        explanation: { effect: item.explanation.effect ?? null, ...Object.fromEntries(Object.entries(item.explanation).filter(([key]) => key === 'effectOrigin')) },
        values: Object.fromEntries(Object.entries(item.values).filter(([key]) => ['archetype', 'tree', 'nodeType'].includes(key))),
        path: shardPaths.get(item.id),
      })),
    });
    for (const item of skills.items) {
      const row = shards.find(shard => shard.path === shardPaths.get(item.id));
      assert.deepEqual(row.dependencies, []);
      assert.deepEqual(JSON.parse(files.get(prefix + row.path)), { ...skills, items: [item] });
    }
    for (const row of manifest.files) {
      const bytes = files.get(prefix + row.path);
      assert.equal(row.sizeBytes, bytes.length);
      assert.equal(row.sha256, sha256(bytes));
    }
  }
});


// Scenario: verified release-local names supplement missing skill and term keys.
// Purpose: publish only names needed by the pinned game source and text batch, without changing any shard.
test('UnitT12_skill_index_publishes_only_pinned_missing_name_references', async () => {
  const source = await loadFixture();
  const version = source.current.gameVersion;
  const { skills } = source.dataByVersion[version];
  const [item] = skills.items;
  item.official = { en: 'Gain {talent_name:%s}.', zh: '獲得{talent_name:%s}。' };
  item.values.params = { talent_name: { value: 'loc_test_base_ability' } };
  const reference = {
    schemaVersion: '1.0.0',
    gameVersion: version,
    sourceCommit: skills.sourceCommit,
    textBatch: skills.textBatch,
    names: {
      loc_test_base_ability: { en: 'Base Ability', zh: '基礎能力' },
      loc_unused: { en: 'Unused', zh: '未引用' }
    }
  };
  const indexFrom = ({ files, current }) =>
    JSON.parse(files.get('data/' + current.data_revision + '/domains/skills-index.json'));
  const build = row => buildSiteData({ source, skillNameReferencesByVersion: { [version]: row } });

  const baseline = buildSiteData({ source });
  const updated = build(reference);
  assert.deepEqual(indexFrom(updated).nameReferences, { loc_test_base_ability: reference.names.loc_test_base_ability });
  assert.deepEqual(indexFrom(updated).items, indexFrom(baseline).items);
  assert.notEqual(updated.current.data_revision, baseline.current.data_revision);
  assert.equal(build({ ...reference, textBatch: '0' }).current.data_revision, baseline.current.data_revision);
  assert.throws(() => build({ ...reference, names: { loc_test_base_ability: { en: '', zh: '不完整' } } }),
    /Invalid skill name reference/);
});

// Scenario: Build a manifest using the retained production inventory's skill, blessing and family IDs.
// Purpose: Keep the verified manifest within the browser's download budget at current production scale.
test('UnitT15_manifest_budget_supports_the_retained_production_inventory', async () => {
  const inventory = JSON.parse(await readFile(new URL('./fixtures/legacy-url-targets.json', import.meta.url)));
  const source = await loadFixture();
  const gameVersion = source.current.gameVersion;
  const data = source.dataByVersion[gameVersion];
  const [skill] = data.skills.items;
  const [blessing] = data.blessings.items;
  const [weapon] = data.weapons.items;
  data.skills.items = inventory.categories.skills.map(id => ({ ...skill, id }));
  data.blessings.items = inventory.categories.blessings.map(id => ({ ...blessing, id }));
  data.weapons.items = inventory.weaponFamilies.map(family => ({ ...weapon, id: family, values: { ...weapon.values, family } }));
  const { files, current } = buildSiteData({ source });
  const bytes = files.get(current.manifest_path.slice(1));
  assert.ok(bytes.length > 256 * 1024 && bytes.length <= 512 * 1024, 'manifest size: ' + bytes.length);
  const result = await fixtureClient(files, current, []).load({ pathname: '/skills/' });
  assert.equal(result.domains.find(row => row.kind === 'skills-index').document.items.length, inventory.categories.skills.length);
});

function fixtureClient(files, pointer, requests) {
  return createSourceClient({
    build: { game_version: pointer.game_version, game_releases: [pointer] },
    fetchImpl: async url => {
      requests.push(url);
      return new Response(files.get(url.slice(1)), { headers: { 'content-type': 'application/json' } });
    },
  });
}

// Scenario: Enter the list, a tree, and known, unknown, or empty IDs with fresh clients.
// Purpose: Fetch the index for each route and exactly one shard only for a known ID.
test('UnitT20_client_fetches_a_skill_shard_only_for_the_selected_id', async () => {
  const source = await loadFixture();
  const { files, current } = buildSiteData({ source });
  const [item] = source.dataByVersion[current.game_version].skills.items;
  const shard = boundedShardPaths('skills', [item.id]).get(item.id);
  for (const [search, expected] of [
    ['', []], ['?archetype=psyker&tree=psyker_tree', []], ['?id=unknown', []], ['?id=', []],
    ['?id=' + encodeURIComponent(item.id), [shard]],
  ]) {
    const requests = [];
    const result = await fixtureClient(files, current, requests).load({ pathname: '/skills/', search });
    assert.ok(result.domains.some(row => row.kind === 'skills-index'));
    assert.ok(!requests.some(url => url.endsWith('/domains/skills.json')));
    assert.deepEqual(requests.filter(url => url.includes('/domains/skills/')), expected.map(name => '/data/' + current.data_revision + '/' + name));
    assert.deepEqual(result.domains.filter(row => row.kind === 'skill').flatMap(row => row.document.items), expected.length ? [item] : []);
  }
});

// Scenario: A correctly pinned manifest uses schema 3.0.0.
// Purpose: Reject the previous Web domain contract in the browser.
test('UnitT30_client_rejects_a_pinned_3_0_0_manifest', async () => {
  const { files, current } = buildSiteData({ source: await loadFixture() });
  const { dataRevision, ...material } = manifestFrom(files, current);
  const pointer = repinManifest(files, { ...material, schemaVersion: '3.0.0' });
  await assert.rejects(fixtureClient(files, pointer, []).load({ pathname: '/skills/' }), /Invalid source manifest/);
});

// Scenario: The index points to a missing manifest row or to a row of another kind.
// Purpose: Reject malformed detail pointers without requesting the shard.
test('UnitT35_client_rejects_an_unlisted_or_wrong_kind_skill_shard', async () => {
  const source = await loadFixture();
  const { files, current } = buildSiteData({ source });
  const { dataRevision, ...material } = manifestFrom(files, current);
  const [item] = source.dataByVersion[current.game_version].skills.items;
  const shard = boundedShardPaths('skills', [item.id]).get(item.id);
  for (const replacement of [[], [{ ...material.files.find(row => row.path === shard), kind: 'blessing' }]]) {
    const rows = [...material.files.filter(row => row.path !== shard), ...replacement];
    const pointer = repinManifest(files, { ...material, files: rows });
    for (const row of rows) files.set('data/' + pointer.data_revision + '/' + row.path, files.get('data/' + dataRevision + '/' + row.path));
    const requests = [];
    await assert.rejects(fixtureClient(files, pointer, requests).load({
      pathname: '/skills/', search: '?id=' + encodeURIComponent(item.id),
    }), /Invalid index shard/);
    assert.ok(!requests.some(url => url.includes('/domains/skills/')));
  }
});

// Scenario: Load a skill list with duplicate IDs, duplicate paths, or an unreferenced shard.
// Purpose: Check the entire index before any shard request, even without a detail ID.
test('UnitT37_client_rejects_non_bijective_skill_indexes_without_fetching_shards', async () => {
  const { files, current } = buildSiteData({ source: await loadFixture() });
  for (const [label, corrupt] of [
    ['duplicate ID', items => { items[1].id = items[0].id; }],
    ['duplicate path', items => { items[1].path = items[0].path; }],
    ['unreferenced shard', items => { items.pop(); }],
  ]) {
    const pointer = repinDomains(files, current, (_rows, domains) => {
      const index = JSON.parse(domains.get(indexPath));
      corrupt(index.items);
      domains.set(indexPath, jsonBytes(index));
    });
    const requests = [];
    await assert.rejects(fixtureClient(files, pointer, requests).load({ pathname: '/skills/' }), /Invalid index shard/, label);
    assert.ok(!requests.some(url => url.includes('/domains/skills/')), label);
  }
});

function renderSkills(domains, query = '') {
  const url = new URL('https://example.test/skills/?version=9.9.2' + query);
  const previousDocument = globalThis.document;
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const createElement = tag => Object.assign(new Element(tag), { style: {} });
  globalThis.document = { head: createElement('head'), createElement, createElementNS: (_ns, tag) => createElement(tag),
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

// Scenario: Render index-only list and tree views, then render the full detail and missing IDs.
// Purpose: Keep lightweight views readable and preserve shard-only presentation and deep links.
test('UnitT40_render_uses_the_index_for_compact_lists_and_trees_and_the_shard_for_detail', async () => {
  const source = await loadFixture();
  const [first, second] = source.dataByVersion['9.9.2'].skills.items;
  first.name.zh = '技能{tier:%s}';
  first.official.zh = null;
  first.values.parents = [second.id];
  const item = ({ id, key, name, official, explanation, values }) => ({
    id, key, name, official: { zh: official.zh }, explanation: { effect: explanation.effect },
    values: { archetype: values.archetype, tree: values.tree, nodeType: values.nodeType },
    path: boundedShardPaths('skills', [id]).get(id),
  });
  const index = { kind: 'skills-index', document: { items: [
    item(first), { ...item(second), official: { zh: '官方後備文字' }, explanation: { effect: null } },
    { ...item(source.dataByVersion['9.9.2'].skills.items[2]), explanation: { effect: null } },
  ] } };
  const icon = 'https://gameslantern.com/storage/sites/darktide/skill.webp';
  const presentation = { kind: 'skill-presentation', document: {
    gameVersion: '9.9.2', schemaVersion: '1.0.0', category: 'skill-presentation',
    icons: { [first.id]: { src: icon, creditHref: icon, creditText: 'Games Lantern' } },
    nameValues: { [first.id]: { tier: 'IV' } },
    trees: [{ archetype: 'psyker', tree: 'psyker_tree', layoutGameVersion: '9.9.2', version: 1,
      nodes: [{ nodeId: 'one', skillId: first.id, x: 0, y: 0, type: 'stat', children: [] }] }],
  } };
  const domains = [index, presentation];
  const query = '&archetype=psyker&tree=psyker_tree';
  const detailHref = '/skills/?id=' + encodeURIComponent(first.id) + '&version=9.9.2';
  for (const search of ['', '&archetype=psyker', query + '&view=list']) {
    const main = renderSkills(domains, search);
    const entries = allNodes(main).filter(node => node.classList.contains('shared-entry'));
    const expectedIds = index.document.items
      .filter(row => !search || row.values.archetype === 'psyker')
      .map(row => row.id);
    assert.deepEqual(entries.map(node => node.dataset.itemId), expectedIds);
    assert.ok(allNodes(entries[0]).some(node => node.href === detailHref && node.textContent === '技能 IV'));
    assert.ok(allNodes(entries[0]).some(node => node.src === icon));
    assert.match(entries[0].textContent, /效果增加/);
    assert.match(entries[0].textContent, /非官方翻譯.*此段由 AI 翻譯/);
    assert.doesNotMatch(entries[0].textContent, /條件說明|unknown_example/);
    assert.match(entries[1].textContent, /官方後備文字/);
    if (!search) assert.match(entries[2].textContent, /此技能尚無繁體中文效果說明。/);
    assert.ok(allNodes(main).some(node => node.href === 'https://darktide.gameslantern.com/'));
  }
  assert.match(renderSkills(domains, '&archetype=unknown').textContent, /目前沒有可顯示的資料。/);
  const tree = allNodes(renderSkills(domains, query));
  assert.equal(tree.find(node => node.className === 'talent-node').title, '技能 IV');
  assert.ok(tree.some(node => node.src === icon));
  const detailSearch = '&id=' + encodeURIComponent(first.id);
  const shard = { kind: 'skill', document: { schemaVersion: '1.1.0', items: [first] } };
  const detail = allNodes(renderSkills([...domains, shard], detailSearch)).find(node => node.tagName === 'article');
  assert.equal(detail?.dataset.itemId, first.id);
  assert.match(detail.textContent, /技能 IV.*實際運作機制.*條件說明.*unknown_example.*原始碼未公開/);
  assert.ok(allNodes(detail).some(node => node.textContent === '前置天賦' && new URL(node.href, 'https://example.test').searchParams.get('id') === second.id));
  for (const id of ['unknown', '']) assert.equal(renderSkills(domains, '&id=' + id).querySelector('h1').textContent, '找不到');
});

// Scenario: Monitor the fixture publication and a repinned pre-deploy 3.0.0 publication.
// Purpose: Keep the live health check working on both sides of the deployment switch.
test('UnitT50_monitor_accepts_both_source_manifest_versions', async t => {
  const options = await mixedSourceFixture(t);
  await buildSourceSite(options);
  const files = await collectFiles(path.join(options.root, 'dist'));
  const version = JSON.parse(files.get('version.json'));
  for (const pointer of version.game_releases) assert.equal(manifestFrom(files, pointer).schemaVersion, '3.1.0');
  assert.equal((await monitorOrigin('https://example.test', { fetch: publicationFetch(files).fetch, transportOptions })).status, 'healthy');

  const source = await loadFixture();
  version.game_releases = version.game_releases.map(pointer => {
    const { dataRevision, ...material } = manifestFrom(files, pointer);
    const skills = jsonBytes(source.dataByVersion[pointer.game_version].skills);
    const rows = material.files.filter(row => !['skills-index', 'skill'].includes(row.kind));
    rows.push({ kind: 'skills', path: 'domains/skills.json', sizeBytes: skills.length, sha256: sha256(skills), dependencies: [] });
    const old = repinManifest(files, { ...material, schemaVersion: '3.0.0', files: rows });
    for (const row of rows) {
      if (row.kind === 'skills') files.set('data/' + old.data_revision + '/' + row.path, skills);
      else copyDomain(files, dataRevision, old.data_revision, row);
    }
    return old;
  });
  const current = version.game_releases.find(pointer => pointer.game_version === version.game_version);
  const html = files.get('index.html').toString().replaceAll(version.data_revision, current.data_revision);
  files.set('index.html', Buffer.from(html));
  version.data_revision = current.data_revision;
  files.set('version.json', jsonBytes(version));
  assert.equal((await monitorOrigin('https://example.test', { fetch: publicationFetch(files).fetch, transportOptions })).status, 'healthy');
});

// Copy one domain row's emitted file or raw-byte parts to another data revision.
const domainFileNames = row => {
  const parts = Object.hasOwn(row, 'partBytes') ? partLayout(row.path, row.sizeBytes, row.partBytes).map(part => part.path) : [];
  return parts.length ? parts : [row.path];
};
function copyDomain(files, fromRevision, toRevision, row) {
  for (const name of domainFileNames(row)) {
    files.set('data/' + toRevision + '/' + name, files.get('data/' + fromRevision + '/' + name));
  }
}

function repinDomains(files, pointer, update) {
  const { dataRevision, ...material } = manifestFrom(files, pointer);
  const domains = new Map(material.files.map(row => [row.path, readDomainBytes(files, 'data/' + dataRevision + '/', row).bytes]));
  update(material.files, domains);
  material.files = material.files.map(({ partBytes, ...row }) => {
    const bytes = domains.get(row.path);
    return { ...row, sizeBytes: bytes.length, sha256: sha256(bytes), ...(bytes.length > PART_BYTES ? { partBytes: PART_BYTES } : {}) };
  });
  const next = repinManifest(files, material);
  for (const [name, bytes] of domains) for (const [part, value] of splitIntoParts(name, bytes)) files.set('data/' + next.data_revision + '/' + part, value);
  return next;
}

function replaceCurrentPointer(files, version, pointer) {
  const next = {
    ...version, data_revision: pointer.data_revision,
    game_releases: version.game_releases.map(row => row.game_version === pointer.game_version ? pointer : row),
  };
  files.set('version.json', jsonBytes(next));
  files.set('index.html', Buffer.from(files.get('index.html').toString().replaceAll(version.data_revision, pointer.data_revision)));
  return next;
}

const indexPath = 'domains/skills-index.json';

// Scenario: Repin the manifest and index after mapping a known ID to another skill's shard.
// Purpose: Reject the incorrect lookup in static verification, operations monitoring, and the browser.
test('UnitT55_rejects_a_pinned_index_pointing_to_another_skill_shard', async t => {
  const options = await mixedSourceFixture(t);
  await buildSourceSite(options);
  const files = await collectFiles(path.join(options.root, 'dist'));
  const version = JSON.parse(files.get('version.json'));
  const current = version.game_releases.find(row => row.game_version === version.game_version);
  let id;
  const pointer = repinDomains(files, current, (_rows, domains) => {
    const index = JSON.parse(domains.get(indexPath));
    const [first, second] = index.items;
    id = first.id;
    [first.path, second.path] = [second.path, first.path];
    domains.set(indexPath, jsonBytes(index));
  });
  const updated = replaceCurrentPointer(files, version, pointer);
  const artifact = JSON.parse(files.get('artifact-manifest.json'));
  files.set('artifact-manifest.json', jsonBytes({ ...artifact, data_revision: pointer.data_revision }));
  assert.throws(() => verifySourceStaticFiles(files, updated, { transportOptions }), /Invalid skill shard/);
  await assert.rejects(monitorOrigin('https://example.test', { fetch: publicationFetch(files).fetch, transportOptions }), /Invalid skill shard/);
  await assert.rejects(fixtureClient(files, pointer, []).load({
    pathname: '/skills/', search: '?id=' + encodeURIComponent(id),
  }), /Invalid index shard/);
});

// Scenario: Publish pinned skill data with a missing index name or an ID-only shard item.
// Purpose: Reject incomplete projections and shard items in static verification and monitoring.
test('UnitT56_verifiers_reject_incomplete_skill_index_and_shard_items', async t => {
  const options = await mixedSourceFixture(t);
  await buildSourceSite(options);
  const original = await collectFiles(path.join(options.root, 'dist'));
  const version = JSON.parse(original.get('version.json'));
  const current = version.game_releases.find(row => row.game_version === version.game_version);

  for (const [label, corrupt, message] of [
    ['index name', (index, domains) => {
      delete index.items[0].name;
      domains.set(indexPath, jsonBytes(index));
    }, /Invalid skill shard index projection/],
    ['ID-only shard', (index, domains) => {
      const { id, path: shardPath } = index.items[0];
      const shard = JSON.parse(domains.get(shardPath));
      shard.items = [{ id }];
      domains.set(shardPath, jsonBytes(shard));
    }, /Invalid skill shard contents/],
  ]) {
    const files = new Map(original);
    const pointer = repinDomains(files, current, (_rows, domains) => corrupt(JSON.parse(domains.get(indexPath)), domains));
    const updated = replaceCurrentPointer(files, version, pointer);
    const artifact = JSON.parse(files.get('artifact-manifest.json'));
    files.set('artifact-manifest.json', jsonBytes({ ...artifact, data_revision: pointer.data_revision }));
    assert.throws(() => verifySourceStaticFiles(files, updated, { transportOptions }), message, label);
    await assert.rejects(monitorOrigin('https://example.test', { fetch: publicationFetch(files).fetch, transportOptions }), message, label);
  }
});

// Scenario: Monitor a pinned 3.1.0 manifest of approximately 370 KB with 64 leading whitespace bytes.
// Purpose: Accept valid manifests regardless of where their schema property appears in the bytes.
test('UnitT57_monitor_accepts_large_manifest_with_leading_whitespace', async t => {
  const options = await mixedSourceFixture(t);
  await buildSourceSite(options);
  const files = await collectFiles(path.join(options.root, 'dist'));
  const version = JSON.parse(files.get('version.json'));
  const current = version.game_releases[0];
  const { dataRevision, ...material } = manifestFrom(files, current);
  const padded = { ...material, padding: 'x'.repeat(370000 - jsonBytes({ ...material, padding: '', dataRevision }).length - 64) };
  const pointer = repinManifest(files, padded);
  const bytes = Buffer.concat([Buffer.alloc(64, 0x20), files.get(pointer.manifest_path.slice(1))]);
  files.set(pointer.manifest_path.slice(1), bytes);
  pointer.manifest_sha256 = sha256(bytes);
  assert.equal(bytes.length, 370000);
  for (const row of material.files) copyDomain(files, dataRevision, pointer.data_revision, row);
  if (version.game_version === pointer.game_version) replaceCurrentPointer(files, version, pointer);
  else files.set('version.json', jsonBytes({ ...version, game_releases: [pointer, ...version.game_releases.slice(1)] }));
  assert.equal((await monitorOrigin('https://example.test', { fetch: publicationFetch(files).fetch, transportOptions })).status, 'healthy');
});

// Scenario: Monitor correctly pinned manifests exceeding their respective schema byte limits.
// Purpose: Fail the health check at the manifest byte limit.
test('UnitT58_monitor_rejects_oversized_source_manifests', async t => {
  const options = await mixedSourceFixture(t);
  await buildSourceSite(options);
  const original = await collectFiles(path.join(options.root, 'dist'));
  const version = JSON.parse(original.get('version.json'));
  const current = version.game_releases[0];
  const { dataRevision, ...material } = manifestFrom(original, current);

  for (const [schemaVersion, byteLength] of [['3.1.0', 528885], ['3.0.0', 256 * 1024 + 1]]) {
    const files = new Map(original);
    const padded = { ...material, schemaVersion, padding: '' };
    const empty = jsonBytes({ ...padded, dataRevision });
    padded.padding = 'x'.repeat(byteLength - empty.length);
    const pointer = repinManifest(files, padded);
    assert.equal(files.get(pointer.manifest_path.slice(1)).length, byteLength);
    for (const row of material.files) {
      for (const name of domainFileNames(row)) {
        files.set('data/' + pointer.data_revision + '/' + name, original.get('data/' + dataRevision + '/' + name));
      }
    }
    if (version.game_version === pointer.game_version) replaceCurrentPointer(files, version, pointer);
    else files.set('version.json', jsonBytes({ ...version, game_releases: [pointer, ...version.game_releases.slice(1)] }));
    const origin = publicationFetch(files);
    await assert.rejects(monitorOrigin('https://example.test', {
      fetch: origin.fetch, transportOptions,
    }), /Source manifest exceeds byte limit/, schemaVersion);
    assert.ok(!origin.requests.some(({ name }) => name.startsWith('/data/' + pointer.data_revision + '/domains/')));
  }
});

// Scenario: A release has more than 32 domains. Two files fail in the opposite order from the manifest.
// Purpose: Bound request concurrency, preserve manifest order, and reuse verified files within the origin check.
test('UnitT60_monitor_bounds_domain_requests_and_reports_in_manifest_order', async t => {
  const options = await mixedSourceFixture(t);
  await buildSourceSite(options);
  const files = await collectFiles(path.join(options.root, 'dist'));
  const version = JSON.parse(files.get('version.json'));
  const pointer = repinDomains(files, version.game_releases[0], (rows, domains) => {
    for (let i = 0; i < 40; i++) {
      const name = 'domains/concurrency-' + i + '.json';
      rows.push({ kind: 'monitor-test', path: name, dependencies: [] });
      domains.set(name, jsonBytes({}));
    }
  });
  const updated = {
    ...version, game_releases: [pointer, ...version.game_releases.slice(1)],
  };
  if (version.game_version === pointer.game_version) replaceCurrentPointer(files, version, pointer);
  else files.set('version.json', jsonBytes(updated));

  // Emitted request paths in manifest order; split documents expand to their parts.
  const domainPaths = updated.game_releases.flatMap(row => manifestFrom(files, row).files.flatMap(file =>
    domainFileNames(file).map(name => '/data/' + row.data_revision + '/' + name)));
  assert.ok(domainPaths.some(name => name.endsWith('.part-0002.bin')), 'fixture covers a split document');
  const failures = updated.game_releases.flatMap(row => manifestFrom(files, row).files.map(file =>
    '/data/' + row.data_revision + '/' + domainFileNames(file)[0])).slice(1, 3);
  const origin = publicationFetch(files);
  let active = 0;
  let peak = 0;
  const completedFailures = [];
  const fetch = async (url, opts) => {
    const name = url.pathname;
    if (!name.includes('/domains/')) return origin.fetch(url, opts);
    active++;
    peak = Math.max(peak, active);
    try {
      await delay(name === failures[0] ? 40 : 1);
      if (failures.includes(name)) completedFailures.push(name);
      return origin.fetch(url, opts);
    } finally {
      active--;
    }
  };

  await assert.rejects(monitorOrigin('https://example.test', { fetch: async (url, opts) => {
    const response = await fetch(url, opts);
    return failures.includes(url.pathname) ? new Response(null, { status: 500 }) : response;
  }, transportOptions }), error => error.message.includes(failures[0]));
  assert.deepEqual(completedFailures, [...failures].reverse());
  assert.ok(peak > 1 && peak <= 16, 'peak concurrent domain requests: ' + peak);

  origin.requests.length = 0;
  peak = 0;
  const result = await monitorOrigin('https://example.test', { fetch, transportOptions });
  assert.ok(peak > 1 && peak <= 16, 'peak concurrent domain requests: ' + peak);
  assert.deepEqual(result.hash_checks.map(row => row.path).filter(name => name.includes('/domains/')), domainPaths);
  assert.deepEqual(origin.requests.filter(row => row.name.includes('/domains/')).map(row => row.name).sort(), [...domainPaths].sort());
});

// Scenario: Offline snapshots repeat a descriptor path or reconstruct an ID from two distinct shards.
// Purpose: Reject duplicate paths and IDs even when the stored bytes agree with their manifest pins.
test('UnitT70_legacy_generator_rejects_duplicate_descriptors_and_skill_ids', async t => {
  const { files, current } = buildSiteData({ source: await loadFixture() });
  const manifest = manifestFrom(files, current);
  const snapshot = await mkdtemp(path.join(path.dirname(fixture), '..', '..', '.static-build-staging-syp741-'));
  t.after(() => rm(snapshot, { recursive: true, force: true }));
  const rows = manifest.files.filter(row => ['skills-index', 'skill'].includes(row.kind));
  const write = async (name, bytes) => {
    const filename = path.join(snapshot, name);
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, bytes);
    return { path: name, sizeBytes: bytes.length, sha256: sha256(bytes) };
  };
  for (const row of rows) await write(row.path, files.get('data/' + current.data_revision + '/' + row.path));
  const duplicate = rows.find(row => row.kind === 'skill');
  await assert.rejects(readOnlineSkills(snapshot, { ...manifest, files: [...manifest.files, duplicate] }), /Duplicate.*descriptor path/);

  const index = JSON.parse(files.get('data/' + current.data_revision + '/' + indexPath));
  const [first, second] = index.items;
  second.id = first.id;
  const duplicatePins = [
    await write(indexPath, jsonBytes(index)),
    await write(second.path, files.get('data/' + current.data_revision + '/' + first.path)),
  ];
  const descriptors = manifest.files.map(row => ({ ...row, ...duplicatePins.find(pin => pin.path === row.path) }));
  await assert.rejects(readOnlineSkills(snapshot, { ...manifest, files: descriptors }), /Duplicate skill ID/);
});

// Scenario: Reconstruct a pinned snapshot with a path for another ID or an array-like shard items object.
// Purpose: Enforce the canonical path and require an actual singleton array.
test('UnitT75_legacy_generator_rejects_noncanonical_paths_and_array_like_items', async t => {
  const { files, current } = buildSiteData({ source: await loadFixture() });
  const manifest = manifestFrom(files, current);
  const snapshot = await mkdtemp(path.join(path.dirname(fixture), '..', '..', '.static-build-staging-syp741-'));
  t.after(() => rm(snapshot, { recursive: true, force: true }));
  const rows = manifest.files.filter(row => ['skills-index', 'skill'].includes(row.kind));

  for (const [label, message] of [
    ['noncanonical path', /Invalid index shard/],
    ['array-like items', /Online snapshot shard ID does not match index/],
  ]) {
    const domains = new Map(rows.map(row => [row.path, files.get('data/' + current.data_revision + '/' + row.path)]));
    const index = JSON.parse(domains.get(indexPath));
    const first = index.items[0];
    const originalPath = first.path;
    const shard = JSON.parse(domains.get(originalPath));
    if (label === 'noncanonical path') first.path = boundedShardPaths('skills', ['other-fixture-skill']).get('other-fixture-skill');
    else shard.items = { 0: shard.items[0], length: 1 };
    domains.set(indexPath, jsonBytes(index));
    domains.set(first.path, jsonBytes(shard));
    const descriptors = [];
    for (const row of rows) {
      const name = row.path === originalPath ? first.path : row.path;
      const bytes = domains.get(name);
      const filename = path.join(snapshot, name);
      await mkdir(path.dirname(filename), { recursive: true });
      await writeFile(filename, bytes);
      descriptors.push({ ...row, path: name, sizeBytes: bytes.length, sha256: sha256(bytes) });
    }
    await assert.rejects(readOnlineSkills(snapshot, { ...manifest, files: descriptors }), message, label);
  }
});
