import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadSourceData } from '../src/build/source-data.mjs';
import { buildSiteData, validateWeaponSeriesMapping } from '../src/build/site-data.mjs';
import { sha256 } from '../src/static/common.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { renderSharedPage } from '../web/shared-render.mjs';
import { Element } from './wp8c-helper.mjs';

async function buildWeaponSeries() {
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data/', import.meta.url)), fixture: true });
  const { weapons } = source.dataByVersion[source.current.gameVersion];
  const marks = ['lasgun_p1', 'lasgun_p2', 'lasgun_p2', 'lasgun_2h_p1', 'dual_shivs_p1'].map((family, i) => ({
    ...weapons.items[0], id: `weapon-${i}`, key: `${family}_m${i + 1}`,
    values: { ...weapons.items[0].values, family, mark: `m${i + 1}` },
  }));
  weapons.items = marks;
  const bundle = buildSiteData({ source });
  const { data_revision: revision, game_version: gameVersion } = bundle.current;
  const prefix = `data/${revision}/`;
  const read = path => JSON.parse(bundle.files.get(prefix + path));
  return { bundle, gameVersion, marks, prefix, read, weapons };
}

function createWeaponClient(bundle, gameVersion, requests = []) {
  return createSourceClient({
    build: { game_version: gameVersion, game_releases: bundle.pointers },
    fetchImpl: async url => {
      requests.push(url);
      return new Response(bundle.files.get(url.slice(1)), { headers: { 'content-type': 'application/json' } });
    },
  });
}

// Scenario: Two models and three marks share a series. A two-handed variant and a dual weapon coexist.
// Purpose: Verify stable model and mark IDs, exact shard coverage, and pinned output bytes.
test('UnitT10_武器系列依型號尾碼歸併並完整保留標記', async () => {
  const { marks, bundle, prefix, read } = await buildWeaponSeries();
  const { files } = read('manifest.json');
  const shards = files.filter(row => row.kind === 'weapon-family');
  assert.equal(shards.length, 3);
  assert.deepEqual(shards.map(row => read(row.path).seriesId).sort(), ['dual_shivs', 'lasgun', 'lasgun_2h']);
  const index = read('domains/weapons-index.json');
  assert.deepEqual(index.items.map(item => item.id).sort(), marks.map(mark => mark.id).sort());
  for (const item of index.items) {
    const mark = marks.find(mark => mark.id === item.id);
    assert.equal(item.family, mark.values.family);
    assert.equal(item.mark, mark.values.mark);
    assert.deepEqual(read(item.path).items.find(row => row.id === item.id), mark);
  }
  assert.equal(index.items.find(item => item.id === marks[0].id).path, index.items.find(item => item.id === marks[1].id).path);
  for (const row of [...shards, files.find(row => row.kind === 'weapons-index')]) {
    const bytes = bundle.files.get(prefix + row.path);
    assert.equal(row.sizeBytes, bytes.length);
    assert.equal(row.sha256, sha256(bytes));
  }
});

// Scenario: A cold list, a model URL, and a mark URL all use the release index.
// Purpose: Never fetch detail data on the list and fetch only one shared series in detail.
test('InterT20_武器路由只請求所屬系列檔', async () => {
  const { bundle, gameVersion, read } = await buildWeaponSeries();
  const index = read('domains/weapons-index.json');
  const first = index.items.find(item => item.id === 'weapon-0');
  const second = index.items.find(item => item.id === 'weapon-1');
  const twoHanded = index.items.find(item => item.id === 'weapon-3');
  const dual = index.items.find(item => item.id === 'weapon-4');
  assert.equal(new Set([first.path, twoHanded.path, dual.path]).size, 3);
  for (const [search, expected] of [
    ['', []],
    ['?family=lasgun_p2&mark=m3', [first.path]],
    ['?id=weapon-0', [second.path]],
    ['?id=weapon-3', [twoHanded.path]],
    ['?family=dual_shivs_p1', [dual.path]],
    ['?id=unknown', []],
  ]) {
    const requests = [];
    const client = createWeaponClient(bundle, gameVersion, requests);
    await client.load({ pathname: '/weapons/', search });
    assert.deepEqual(requests.filter(url => url.includes('/domains/weapons/')).map(url => url.slice(url.indexOf('domains/'))), expected);
  }
});



// Scenario: A valid series release is independently altered at the index or detail layer.
// Purpose: Reject cross-series references, missing marks, and changes to the transported source record.
test('UnitT30_契約拒絕錯誤系列指向或標記內容', async () => {
  const { read, weapons } = await buildWeaponSeries();
  const rows = read('manifest.json').files;
  const indexPath = 'domains/weapons-index.json';
  const index = read(indexPath);
  const lasgunPath = index.items.find(item => item.id === 'weapon-0').path;
  const dualPath = index.items.find(item => item.id === 'weapon-4').path;
  assert.doesNotThrow(() => validateWeaponSeriesMapping(rows, read, weapons));

  const scenarios = [
    [indexPath, doc => { doc.items.find(item => item.id === 'weapon-0').path = dualPath; }, /Invalid weapon series index/],
    [lasgunPath, doc => { doc.items.pop(); }, /Invalid weapon series contents/],
    [lasgunPath, doc => { doc.items[0].name.zh = '不同的名稱'; }, /Invalid weapon series projection/],
  ];
  for (const [changedPath, change, expectedError] of scenarios) {
    const readChanged = path => {
      const document = read(path);
      if (path === changedPath) change(document);
      return document;
    };
    assert.throws(() => validateWeaponSeriesMapping(rows, readChanged, weapons), expectedError);
  }
});


// Scenario: Open model and mark routes from a shard containing marks for two models.
// Purpose: Preserve precise display and the old mark selector while loading a whole series.
test('InterT40_同系列的詳情只顯示指定型號及標記', async () => {
  const { bundle, gameVersion } = await buildWeaponSeries();
  const client = createWeaponClient(bundle, gameVersion);
  for (const [search, expected] of [
    ['?family=lasgun_p2', ['weapon-1', 'weapon-2']],
    ['?id=weapon-1', ['weapon-1']],
    ['?family=lasgun_p2&mark=m3', ['weapon-2']],
    ['?family=lasgun_p1&mark=m3', []],
  ]) {
    const result = await client.load({ pathname: '/weapons/', search });
    const main = new Element('main');
    const original = globalThis.document;
    globalThis.document = {
      head: new Element('head'),
      createElement: tag => new Element(tag),
      createElementNS: (_namespace, tag) => new Element(tag),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    try {
      renderSharedPage({ main, buildMeta: new Element('p'), url: new URL('/weapons/' + search, 'https://example.test'), result });
      assert.deepEqual(main.childNodes.filter(node => node.dataset.itemId).map(node => node.dataset.itemId), expected);
      if (!expected.length) assert.match(main.textContent, /找不到/);
    } finally {
      globalThis.document = original;
    }
  }
});
