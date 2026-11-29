import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildIconPresentation } from '../src/build/icon-presentation.mjs';
import { isMediaAssetsAttachmentUrl } from '../web/skill-presentation.mjs';
import { sourceIconPresentation } from '../web/shared-view.mjs';
import { buildSiteData } from '../src/build/site-data.mjs';
import { loadSourceData } from '../src/build/source-data.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { renderSharedPage } from '../web/shared-render.mjs';

const media = 'https://github.com/user-attachments/assets/abcdef01-2345-6789-abcd-0123456789ab';
const gl = key => `https://gameslantern.com/storage/sites/darktide/blessings/${key}.png`;
const asset = (id, source_url = media, href = gl(id), fields = {}) => ({
  asset_id: id, attribution: { href, text: `署名 ${id}` }, source_url, sha256: null, media_type: null, ...fields,
});
const item = key => ({ id: `darktide:blessing:${key}`, key, name: { zh: key, origin: 'official' },
  official: { zh: '效果', en: null }, explanation: { effect: '效果', conditions: '', calculation: '', notes: '', extra: '' }, errata: [], values: {} });
const items = ['z', 'a', '無圖', 'é'].map(item);
const published = {
  assets: [asset('variant'), asset('first', media, gl('first'), { sha256: 'a'.repeat(64), media_type: 'image/png' }),
    asset('last'), asset('bad', media, 'https://evil.test/image.png')],
  variants: [{ variant_id: 'z', asset_ids: ['variant'] }, { variant_id: 'a', asset_ids: [] }],
  blessings: [{ blessing_id: 'z-last', variant_ids: ['z', 'a'], asset_ids: ['last'] },
    { blessing_id: 'a-first', variant_ids: ['a', 'é'], asset_ids: ['first'] },
    { blessing_id: 'bad', variant_ids: ['無圖'], asset_ids: ['bad'] }],
};
const build = (content = published, entries = items) => buildIconPresentation({ published: content, blessings: { items: entries }, gameVersion: '1.13.4' });

// Scenario: Supply an exact attachment URL and independent malformed alternatives.
// Purpose: Restrict image requests to the specified host and lowercase UUID path.
test('UnitT10_附件白名單只接受完整小寫_UUID_網址', () => {
  assert.equal(isMediaAssetsAttachmentUrl(media), true);
  for (const value of [
    media.replace('abcdef01', 'Abcdef01'), media.slice(0, -1), media + 'a', media.replace('abcdef01-', 'abcdef01'),
    media.replace('https:', 'http:'), media.replace('github.com', 'example.test'),
    media.replace('github.com', 'github.com.evil.test'), media.replace('github.com', 'evil.test/github.com'),
    media + '?raw=1', media + '#image', media + '/', media + '/extra', media.replace('/assets/', '/files/'),
    media.replace('github.com', 'user:pass@github.com'), media.replace('github.com', 'github.com:443'),
    null, undefined, {}, 1, true,
  ]) assert.equal(isMediaAssetsAttachmentUrl(value), false, String(value));
});

// Scenario: Variant and blessing assets overlap, and blessing declarations arrive unsorted.
// Purpose: Preserve variant priority, deterministic ordering and the optional category contract.
test('UnitT20_祝福建置優先變體並以最小祝福識別碼及_UTF8_排序', () => {
  const document = build();
  assert.deepEqual(Object.keys(document.blessings), ['darktide:blessing:a', 'darktide:blessing:z', 'darktide:blessing:é']);
  assert.equal(document.blessings[items[0].id].src, gl('variant'));
  assert.equal(document.blessings[items[1].id].src, gl('first'));
  assert.equal(document.blessings[items[1].id].mediaSrc, media);
  assert.equal(document.blessings[items[0].id].mediaSrc, media);
  assert.equal(document.blessings[items[2].id], undefined);
  assert.deepEqual(document.weapons, {});
  assert.deepEqual(build({ ...published, blessings: published.blessings.toReversed() }, items.toReversed()), document);
  assert.equal(document.schemaVersion, '1.0.0');
  assert.equal(document.category, 'icon-presentation');
  assert.equal(document.gameVersion, '1.13.4');
});

// Scenario: Missing asset references or invalid attachment URLs reach the builder.
// Purpose: Omit unknown icons while retaining valid Games Lantern-only records.
test('UnitT30_祝福建置保留合法_GL_並省略無效附件與缺少資產', () => {
  const document = build({ ...published, assets: [asset('variant', 'https://evil.test/image.png')] });
  assert.deepEqual(document.blessings, { [items[0].id]: { src: gl('variant'), creditHref: gl('variant'), creditText: '署名 variant' } });
  assert.deepEqual(build(null).blessings, {});
});

// Scenario: Documents or icons independently violate metadata, source allowlist or credit equality rules.
// Purpose: Reject each invalid record independently while stripping only invalid optional media sources.
test('UnitT40_祝福前端驗證版本識別碼來源與署名並剝除無效附件', () => {
  const document = build();
  const byId = new Map(items.map(entry => [entry.id, entry]));
  const id = items[0].id;
  const icon = document.blessings[id];
  const validate = value => sourceIconPresentation(value, '1.13.4', byId).blessings;
  assert.equal(validate(document).get(id).mediaSrc, media);
  assert.equal(validate({ ...document, blessings: { [id]: { ...icon, mediaSrc: 'https://evil.test/x' } } }).get(id).mediaSrc, undefined);
  for (const replacement of [
    { src: 'https://evil.test/x.png', creditHref: 'https://evil.test/x.png' },
    { creditHref: gl('different') },
    { creditHref: 'https://evil.test/x' },
    { creditText: ' ' },
  ]) {
    assert.equal(validate({ ...document, blessings: { [id]: { ...icon, ...replacement } } }).size, 0);
  }
  for (const replacement of [{ schemaVersion: '2.0.0' }, { gameVersion: '1.13.3' }, { category: 'skills' }]) {
    assert.equal(validate({ ...document, ...replacement }).size, 0);
  }
  assert.equal(validate(null).size, 0);
  assert.equal(sourceIconPresentation(document, '1.13.4', new Map()).blessings.size, 0);
});

class IconElement {
  constructor(tag) { this.tagName = tag; this.childNodes = []; this.attributes = {}; this.dataset = {}; this.events = new Map(); this.className = ''; this.value = ''; this.srcWrites = []; }
  classList = {
    add: token => { this.className = [...new Set([...this.className.split(' '), token])].join(' ').trim(); },
    remove: token => { this.className = this.className.split(' ').filter(x => x !== token).join(' '); },
    contains: token => this.className.split(' ').includes(token),
  };
  set src(value) { this.currentSrc = value; this.srcWrites.push(value); }
  get src() { return this.currentSrc; }
  append(...nodes) { this.childNodes.push(...nodes); }
  replaceChildren(...nodes) { this.childNodes = nodes; this.value = ''; }
  set textContent(value) { this.value = String(value); this.childNodes = []; }
  get textContent() { return this.value + this.childNodes.map(x => x.textContent).join(''); }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(event, handler) { this.events.set(event, handler); }
  querySelector(tag) { return this.childNodes.find(x => x.tagName === tag); }
  focus() {}
}
const all = root => [root, ...root.childNodes.flatMap(all)];
const previousDocument = globalThis.document;
before(() => { globalThis.document = { head: new IconElement('head'), createElement: tag => new IconElement(tag),
  createElementNS: (_ns, tag) => new IconElement(tag), querySelector: () => null, querySelectorAll: () => [] }; });
after(() => { globalThis.document = previousDocument; });
function render(document = build(), query = '') {
  const main = new IconElement('main');
  renderSharedPage({ main, buildMeta: new IconElement('p'), url: new URL(`https://example.test/blessings/?${query}`), result: {
    sourceData: true, manifest: { gameVersion: '1.13.4', dataRevision: 'a'.repeat(64) }, versions: [],
    domains: [{ kind: 'blessings-index', document: { items } }, { kind: 'icon-presentation', document },
      { kind: 'blessing', document: { schemaVersion: '1.1.0', items } }],
  } });
  return all(main);
}

// Scenario: A blessing list contains shared images and an unmapped item.
// Purpose: Keep one icon per row, conditional attribution and unmodified detail pages.
test('UnitT50_祝福列表逐筆放圖示與唯一頁面署名且詳情不加圖', () => {
  const nodes = render();
  const rows = nodes.filter(node => node.tagName === 'li');
  assert.equal(rows.length, items.length);
  for (const row of rows) assert.equal(all(row).filter(node => node.className === 'entry-icon').length, 1);
  const missing = rows.find(row => row.textContent === '無圖');
  assert.equal(all(missing).filter(node => node.attributes.class === 'talent-icon-fallback').length, 1);
  assert.equal(all(missing).filter(node => node.tagName === 'img').length, 0);
  const credits = nodes.filter(node => node.className === 'asset-credit');
  assert.equal(credits.length, 1);
  assert.equal(credits[0].href, 'https://darktide.gameslantern.com/');
  assert.equal(credits[0].textContent, '圖示素材來源：Games Lantern');
  assert.equal(render({ ...build(), blessings: {} }).filter(node => node.className === 'asset-credit').length, 0);
  assert.equal(render(build(), `id=${encodeURIComponent(items[0].id)}`).filter(node => node.className === 'entry-icon').length, 0);
});

// Scenario: Fake image events simulate media failure, GL failure, then late errors and loads.
// Purpose: Keep the fallback visible after exhaustion and guarantee finite attempts without network requests.
test('UnitT60_祝福圖片依附件與_GL_降級且耗盡後不再重試', () => {
  const container = render().find(node => node.className === 'entry-icon');
  const [fallback, image] = container.childNodes;
  assert.equal(image.src, media);
  assert.equal(image.dataset.iconSource, 'media-assets');
  image.events.get('error')();
  assert.equal(image.src, gl('variant'));
  assert.equal(image.dataset.iconSource, 'games-lantern');
  assert.ok(image.classList.contains('icon-pending'));
  image.events.get('load')();
  assert.ok(Object.hasOwn(fallback.attributes, 'hidden'));
  assert.ok(!image.classList.contains('icon-pending'));
  image.events.get('error')();
  assert.equal(image.dataset.iconSource, 'fallback');
  assert.ok(!Object.hasOwn(fallback.attributes, 'hidden'));
  assert.ok(image.classList.contains('icon-pending'));
  const writes = image.srcWrites.length;
  image.events.get('error')();
  assert.equal(image.srcWrites.length, writes);
  image.events.get('load')();
  assert.ok(!Object.hasOwn(fallback.attributes, 'hidden'));
  assert.ok(image.classList.contains('icon-pending'));
  assert.equal(image.dataset.iconSource, 'fallback');
  assert.equal(image.src, gl('variant'));
  assert.equal(image.srcWrites.length, writes);
  const document = build();
  delete document.blessings[items[0].id].mediaSrc;
  const direct = render(document).find(node => node.tagName === 'img');
  assert.equal(direct.src, gl('variant'));
  assert.equal(direct.dataset.iconSource, 'games-lantern');
  direct.events.get('error')();
  assert.equal(direct.dataset.iconSource, 'fallback');
});

// Scenario: Build with and without published content, then request blessing and weapon routes.
// Purpose: Verify optional icon domains on blessing and all weapon routes.
test('InterT70_建置與用戶端選用圖示_domain_涵蓋武器列表家族與詳情', async () => {
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data', import.meta.url)), fixture: true });
  for (const content of [null, published]) {
    const bundle = buildSiteData({ source, published: content });
    const pointer = bundle.current;
    const client = createSourceClient({ build: { game_version: source.current.gameVersion, game_releases: bundle.pointers },
      fetchImpl: async path => new Response(bundle.files.get(path.slice(1)), { headers: { 'content-type': 'application/json' } }) });
    const blessings = await client.load({ pathname: '/blessings/' });
    assert.equal(blessings.domains.some(row => row.kind === 'icon-presentation'), Boolean(content));
    const index = JSON.parse([...bundle.files].find(([path]) => path.endsWith('/domains/weapons-index.json'))[1]);
    for (const search of ['', `?family=${encodeURIComponent(index.items[0].family)}`, `?id=${encodeURIComponent(index.items[0].id)}`]) {
      const weapons = await client.load({ pathname: '/weapons/', search });
      assert.equal(weapons.status, 'ready');
      assert.equal(weapons.domains.some(row => row.kind === 'weapons-index'), true);
      assert.equal(weapons.domains.some(row => row.kind === 'icon-presentation'), Boolean(content));
    }
    const manifest = JSON.parse(bundle.files.get(pointer.manifest_path.slice(1)));
    assert.equal(manifest.files.some(row => row.path === 'domains/icon-presentation.json'), Boolean(content));
  }
});

const weapon = (family, mark = '一型') => ({ ...item(`${family}-${mark}`), id: `darktide:weapon:${family}-${mark}`,
  values: { family, mark, actions: [], bars: [], blessings: [] } });
const weaponItems = [weapon('z'), weapon('a'), weapon('z', '二型'), weapon('無圖'), weapon('é')];
const weaponPublished = {
  ...published,
  assets: [...published.assets, asset('weapon'),
    asset('mark-first', 'https://evil.test/image.png', gl('mark-first'), { sha256: 'b'.repeat(64), media_type: 'image/png' }),
    asset('mark-last')],
  weapons: [{ weapon_id: 'z', asset_ids: ['weapon'] }, { weapon_id: 'a', asset_ids: [] },
    { weapon_id: '無圖', asset_ids: ['bad'] }, { weapon_id: 'not-in-source', asset_ids: ['weapon'] }],
  marks: [{ weapon_id: 'z', mark_id: 'a', asset_ids: ['mark-first'] },
    { weapon_id: 'a', mark_id: 'z', asset_ids: ['mark-last'] },
    { weapon_id: 'a', mark_id: 'é', asset_ids: ['mark-last'] },
    { weapon_id: 'a', mark_id: 'a', asset_ids: ['mark-first'] },
    { weapon_id: 'a', mark_id: '0', asset_ids: [] },
    { weapon_id: 'é', mark_id: 'a', asset_ids: ['mark-last'] }],
};
const buildWeapons = (content = weaponPublished, entries = weaponItems) => buildIconPresentation({
  published: content, blessings: { items }, weapons: { items: entries }, gameVersion: '1.13.4',
});

// Scenario: Weapon and mark layers overlap, assets have null and populated optional metadata.
// Purpose: Preserve weapon priority, UTF-8 determinism and existing blessing output.
test('UnitT80_武器建置優先武器層再取最小型號並依_UTF8_排序且祝福不變', () => {
  const document = buildWeapons();
  assert.deepEqual(Object.keys(document.weapons), ['a', 'z', 'é']);
  assert.equal(document.weapons.z.src, gl('weapon'));
  assert.equal(document.weapons.z.mediaSrc, media);
  assert.deepEqual(document.weapons.a, { src: gl('mark-first'), creditHref: gl('mark-first'), creditText: '署名 mark-first' });
  assert.deepEqual(document.blessings, build(weaponPublished).blessings);
  assert.deepEqual(buildWeapons({ ...weaponPublished, weapons: weaponPublished.weapons.toReversed(),
    marks: weaponPublished.marks.toReversed() }, weaponItems.toReversed()), document);
  assert.deepEqual(buildWeapons(null).weapons, {});
  assert.deepEqual(buildWeapons({ ...weaponPublished, weapons: [], marks: [] }).weapons, {});
  assert.equal(buildWeapons({ ...weaponPublished, weapons: [{ weapon_id: 'z', asset_ids: ['missing'] }] }).weapons.z, undefined);
  assert.equal(buildWeapons({ ...weaponPublished, assets: weaponPublished.assets.filter(row => row.asset_id !== 'mark-last') }).weapons.é, undefined);
  const markOnly = buildWeapons({ ...weaponPublished, weapons: [] });
  assert.equal(markOnly.weapons.z.src, gl('mark-first'));
  assert.equal(document.schemaVersion, '1.0.0');
});

// Scenario: Each weapon validation constraint is violated independently.
// Purpose: Drop invalid records and only strip invalid optional attachments.
test('UnitT90_武器前端驗證家族版本白名單署名並剝除無效附件', () => {
  const document = buildWeapons();
  const icon = document.weapons.z;
  const validate = value => sourceIconPresentation(value, '1.13.4', new Map(), new Set(['z']));
  assert.deepEqual(validate(document).weapons.get('z'), icon);
  assert.deepEqual(validate({ ...document, weapons: { z: { ...icon, mediaSrc: 'https://evil.test/image.png' } } }).weapons.get('z'),
    { src: icon.src, creditHref: icon.creditHref, creditText: icon.creditText });
  for (const replacement of [
    { src: 'https://evil.test/image.png', creditHref: 'https://evil.test/image.png' },
    { creditHref: gl('another-valid-image') }, { creditText: ' ' },
  ]) assert.equal(validate({ ...document, weapons: { z: { ...icon, ...replacement } } }).weapons.size, 0);
  assert.equal(validate(document).weapons.has('a'), false);
  assert.equal(sourceIconPresentation(document, '1.13.4', new Map()).weapons.size, 0);
  for (const invalid of [null, { ...document, gameVersion: '1.13.3' }, { ...document, schemaVersion: '2.0.0' },
    { ...document, category: 'skills' }]) {
    const result = validate(invalid);
    assert.equal(result.weapons.size, 0);
    assert.equal(result.blessings.size, 0);
  }
});

function renderWeapons(document = buildWeapons(), query = '') {
  const main = new IconElement('main');
  renderSharedPage({ main, buildMeta: new IconElement('p'), url: new URL(`https://example.test/weapons/?${query}`), result: {
    sourceData: true, manifest: { gameVersion: '1.13.4', dataRevision: 'a'.repeat(64) }, versions: [],
    domains: [{ kind: 'weapons-index', document: { items: weaponItems.map(entry => ({ ...entry, family: entry.values.family })) } },
      { kind: 'icon-presentation', document }, { kind: 'weapon-family', document: { schemaVersion: '1.0.0', items: weaponItems } }],
  } });
  return { main, nodes: all(main), nav: main.childNodes.find(node => node.attributes['aria-label'] === '武器型號') };
}

// Scenario: Family navigation appears on list, family and detail routes with optional icons.
// Purpose: Keep link order, text and URLs, one icon per family, one credit and no mark content icons.
test('UnitT100_武器導覽每族一圖保留連結順序與唯一署名且型號詳情不加圖', () => {
  for (const query of ['', 'family=z', `id=${encodeURIComponent(weaponItems[0].id)}`, 'family=z&version=1.13.4']) {
    const { main, nodes, nav } = renderWeapons(buildWeapons(), query);
    assert.equal(nav.attributes['aria-label'], '武器型號');
    assert.deepEqual(nav.childNodes.map(node => node.href), ['z', 'a', '無圖', 'é'].map(family =>
      `/weapons/?${new URLSearchParams({ family, ...(query.includes('version=') ? { version: '1.13.4' } : {}) })}`));
    assert.deepEqual(nav.childNodes.map(node => node.textContent), ['z-一型', 'a-一型', '無圖-一型', 'é-一型']);
    assert.ok(nav.childNodes.every(node => node.className === (query ? 'source-skill-link' : 'source-skill-link weapon-family-card')));
    assert.ok(nav.childNodes.every(node => all(node).filter(n => n.className === 'entry-icon').length === 1));
    const outside = nodes.filter(node => !all(nav).includes(node));
    assert.equal(outside.filter(node => node.className === 'entry-icon').length, 0);
    const credits = nodes.filter(node => node.className === 'asset-credit');
    assert.equal(credits.length, 1);
    assert.equal(credits[0].href, 'https://darktide.gameslantern.com/');
    assert.equal(credits[0].textContent, '圖示素材來源：Games Lantern');
    assert.equal(main.childNodes[main.childNodes.indexOf(nav) + 1], credits[0]);
    for (const row of [nav.childNodes[2]]) {
      assert.equal(all(row).filter(node => node.tagName === 'img').length, 0);
      assert.equal(all(row).filter(node => node.attributes.class === 'talent-icon-fallback').length, 1);
    }
    if (query) assert.ok(outside.some(node => node.tagName === 'article'));
  }
  for (const document of [undefined, { ...buildWeapons(), weapons: {} }]) {
    const rendered = renderWeapons(document === undefined ? null : document);
    assert.equal(rendered.nodes.filter(node => node.className === 'asset-credit').length, 0);
    assert.equal(all(rendered.nav).filter(node => node.tagName === 'img').length, 0);
    assert.equal(all(rendered.nav).filter(node => node.className === 'entry-icon').length, 4);
  }
});

// Scenario: Fake image events exhaust media and GL candidates, including late load/error events.
// Purpose: Keep a finite fallback chain and start GL-only icons at the right candidate.
test('UnitT110_武器圖片附件_GL_預設降級且耗盡後事件不再改變狀態', () => {
  const { nav } = renderWeapons();
  const [fallback, image] = all(nav.childNodes[0]).find(node => node.className === 'entry-icon').childNodes;
  assert.equal(image.src, media);
  assert.equal(image.dataset.iconSource, 'media-assets');
  image.events.get('error')();
  assert.equal(image.src, gl('weapon'));
  assert.equal(image.dataset.iconSource, 'games-lantern');
  image.events.get('load')();
  assert.ok(Object.hasOwn(fallback.attributes, 'hidden'));
  image.events.get('error')();
  assert.equal(image.dataset.iconSource, 'fallback');
  assert.ok(!Object.hasOwn(fallback.attributes, 'hidden'));
  const writes = [...image.srcWrites];
  for (const event of ['error', 'load', 'error', 'load']) image.events.get(event)();
  assert.deepEqual(image.srcWrites, writes);
  assert.equal(image.src, gl('weapon'));
  assert.equal(image.dataset.iconSource, 'fallback');
  assert.ok(image.classList.contains('icon-pending'));
  assert.ok(!Object.hasOwn(fallback.attributes, 'hidden'));
  const direct = all(nav.childNodes[1]).find(node => node.tagName === 'img');
  assert.equal(direct.src, gl('mark-first'));
  assert.equal(direct.dataset.iconSource, 'games-lantern');
  direct.events.get('error')();
  assert.equal(direct.dataset.iconSource, 'fallback');
});
