import test from 'node:test';
import { readBuiltDomain } from './helpers/domain-reader.mjs';
import assert from 'node:assert/strict';
import { loadSourceData, CATEGORIES } from '../src/build/source-data.mjs';
import { buildSiteData, MAX_DOMAIN_BYTES, boundedShardPaths, weaponFamilyPaths, validateSkillShardMapping } from '../src/build/site-data.mjs';
import { sha256 } from '../src/static/common.mjs';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createSharedViewModel } from '../web/shared-view.mjs';
// Scenario: The second version reaches each injected reader limit and then exceeds it by one byte.
// Purpose: Protect both per-category and per-version capacity boundaries at build time.
test('UnitT08_source_capacity_boundaries', async () => {
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data/', import.meta.url)), fixture: true });
  const version = source.current.versions[1], names = CATEGORIES.map(c => `${version}/${c}.json`);
  const largest = Math.max(...names.map(n => source.rawFiles.get(n).length));
  const total = source.rawFiles.get('current.json').length + names.reduce((n, name) => n + source.rawFiles.get(name).length, 0);
  assert.doesNotThrow(() => buildSiteData({ source, transportOptions: { maxCategoryBytes: largest, maxVersionBytes: total } }));
  const category = names.find(n => source.rawFiles.get(n).length === largest).split('/')[1].replace('.json', '');
  assert.throws(() => buildSiteData({ source, transportOptions: { maxCategoryBytes: largest - 1, maxVersionBytes: total } }), new RegExp(`${version}/${category}.*${largest}.*${largest - 1}`));
  assert.throws(() => buildSiteData({ source, transportOptions: { maxCategoryBytes: largest, maxVersionBytes: total - 1 } }), new RegExp(`${version}.*skills.*weapons.*blessings.*terms.*current.json.*${total}.*${total - 1}`));
});
// Scenario: Two families map to the same generated name. Purpose: Fail with both identities rather than overwrite a shard.
test('UnitT05_型號檔名碰撞時列出衝突型號', () => {
  assert.throws(() => weaponFamilyPaths(['a?', 'a!'], () => '0'.repeat(64)), /a[?!].*a[?!]/);
});
// Scenario: Blessing IDs are mapped repeatedly and then collide under a simulated digest.
// Purpose: Keep names deterministic, within the client path contract, and fail with both conflicting IDs.
test('UnitT06_祝福分檔名稱決定性與碰撞失敗', () => {
  const ids = ['darktide:blessing:' + 'a'.repeat(240), 'darktide:blessing:' + ':'.repeat(100)];
  const first = boundedShardPaths('blessings', ids);
  const second = boundedShardPaths('blessings', ids);
  assert.deepEqual(first, second);
  for (const [id, path] of first) {
    assert.ok(path.startsWith('domains/blessings/'));
    assert.ok(path.split('/').at(-1).length <= 64);
    assert.ok(path.endsWith('.json'));
    assert.ok(id.length > 0);
  }
  const collisionIds = ['darktide:blessing:' + 'x'.repeat(30) + 'a', 'darktide:blessing:' + 'x'.repeat(30) + 'b'];
  assert.throws(() => boundedShardPaths('blessings', collisionIds, () => '0'.repeat(64)), /darktide:blessing:.*darktide:blessing:/);
});
// Scenario: Split both fixture versions twice. Purpose: preserve source items and deterministic manifests.
test('UnitT10_分檔保留完整item且雜湊大小與決定性正確', async () => {
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data/', import.meta.url)), fixture: true });
  const a = buildSiteData({ source }); const b = buildSiteData({ source });
  assert.deepEqual(a, b);
  assert.equal(a.pointers.length, 2);
  for (const pointer of a.pointers) {
    const manifest = JSON.parse(a.files.get(pointer.manifest_path.slice(1)));
    for (const file of manifest.files) {
      const bytes = a.files.get(`data/${manifest.dataRevision}/${file.path}`);
      assert.equal(file.sha256, sha256(bytes)); assert.equal(file.sizeBytes, bytes.length);
      assert.ok(bytes.length <= MAX_DOMAIN_BYTES);
    }
    for (const category of CATEGORIES) {
      const docs = manifest.files.filter(f => f.kind === category || f.kind === ({ skills: 'skill', weapons: 'weapon-family', blessings: 'blessing' })[category]);
      const items = docs.flatMap(f => JSON.parse(a.files.get(`data/${manifest.dataRevision}/${f.path}`)).items).sort((a,b)=>a.id.localeCompare(b.id));
      assert.deepStrictEqual(items, source.dataByVersion[pointer.game_version][category].items);
    }
    assert.equal(manifest.files.some(f=>f.kind==='game-changes'), pointer.game_version==='9.9.2');
  }
  for (const [name, bytes] of source.rawFiles) assert.deepEqual(a.files.get(`source-data/${name}`), bytes);
});

// Scenario: Skills share a source name key or omit it, and each published index row is checked against its shard.
// Purpose: Preserve exact keys and paths while rejecting missing, swapped, or fabricated index values.
test('UnitT11_技能來源名稱鍵保留重複與缺值並逐筆驗證', async () => {
  // Given
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data/', import.meta.url)), fixture: true });
  const skills = source.dataByVersion[source.current.gameVersion].skills.items;
  const original = structuredClone(skills[0]);
  skills.splice(0, skills.length, ...[0, 1, 2, 3, 4].map(i => ({ ...structuredClone(original), id: `skill-${i}` })));
  skills[0].source = { text: { keys: { name: ' loc_shared ' } } };
  skills[1].source = { text: { keys: { name: ' loc_shared ' } } };
  skills[2].source = { text: { keys: { name: 'loc_other' } } };
  skills[3].source = { text: { keys: { name: null } } };
  delete skills[4].source;
  // When
  const bundle = buildSiteData({ source });
  const pointer = bundle.pointers.find(p => p.game_version === source.current.gameVersion);
  const prefix = `data/${pointer.data_revision}/`;
  const read = path => JSON.parse(bundle.files.get(prefix + path));
  const manifest = read('manifest.json');
  const index = read('domains/skills-index.json');
  // Then
  assert.deepEqual(index.items.map(item => item.sourceNameKey), [' loc_shared ', ' loc_shared ', 'loc_other', null, null]);
  assert.equal(new Set(index.items.map(item => item.path)).size, skills.length);
  for (const [i, item] of index.items.entries()) {
    assert.deepEqual(item.name, skills[i].name);
    assert.deepEqual(read(item.path).items, [skills[i]]);
    assert.equal(item.path, boundedShardPaths('skills', [skills[i].id]).get(skills[i].id));
  }
  const validate = items => validateSkillShardMapping(manifest.files, path => path === 'domains/skills-index.json' ? { ...index, items } : read(path));
  assert.doesNotThrow(() => validate(index.items));
  for (const corrupt of [item => { delete item.sourceNameKey; }, item => { item.sourceNameKey = 'loc_other'; }, item => { item.sourceNameKey = 'invented'; }]) {
    const items = structuredClone(index.items);
    corrupt(items[0]);
    assert.throws(() => validate(items), /Invalid skill shard index projection/);
  }
});

// Scenario: A source skill contains a non-string name key instead of a string or null.
// Purpose: Reject malformed source data rather than publishing it as a usable lookup key.
test('UnitT12_技能來源名稱鍵型別無效時拒絕建置', async () => {
  // Given
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data/', import.meta.url)), fixture: true });
  const skill = source.dataByVersion[source.current.gameVersion].skills.items[0];
  for (const invalid of [42, false, {}, []]) {
    skill.source = { text: { keys: { name: invalid } } };
    // When / Then
    assert.throws(() => buildSiteData({ source }), /Invalid skill source name key/);
  }
});

// Scenario: First fixture version receives the exact frozen W12 domain.
// Purpose: Keep old-format history readable while generating new-format later changes.
test('UnitT20_凍結資料接入與fixture新增移除變動皆可讀', async () => {
  const source=await loadSourceData({directory:fileURLToPath(new URL('./fixtures/source-data/',import.meta.url)),fixture:true});
  const frozen=JSON.parse(await readFile(new URL('../content/history/1.13.4/game-changes.json',import.meta.url)));
  const bundle=buildSiteData({source,frozen:{'9.9.1':frozen}});
  const first=bundle.pointers[0];const old=readBuiltDomain(bundle.files,first.data_revision,'domains/game-changes.json');
  assert.deepStrictEqual(old,frozen);
  const view=createSharedViewModel({domains:[old],gameReleaseId:old.gameReleaseId});assert.equal(view.getGameChanges({}).items.length,18);
  const next=bundle.pointers[1];const changes=readBuiltDomain(bundle.files,next.data_revision,'domains/game-changes.json');
  assert.deepEqual([...new Set(changes.changes.map(c=>c.type))].sort(),['added','changed','removed']);
  assert.deepEqual(changes.changes.filter(c=>c.type==='changed').map(c=>c.fields.map(f=>f.path)),[['explanation.effect'],['explanation.effect'],['explanation.effect'],['explanation.effect']]);
});
