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
  assert.equal(Object.hasOwn(document, 'weapons'), false);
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
// Purpose: Verify optional domain integration and keep weapon loading unchanged.
test('InterT70_建置與用戶端選用祝福圖示_domain_且武器不載入', async () => {
  const source = await loadSourceData({ directory: fileURLToPath(new URL('./fixtures/source-data', import.meta.url)), fixture: true });
  for (const content of [null, published]) {
    const bundle = buildSiteData({ source, published: content });
    const pointer = bundle.current;
    const client = createSourceClient({ build: { game_version: source.current.gameVersion, game_releases: bundle.pointers },
      fetchImpl: async path => new Response(bundle.files.get(path.slice(1)), { headers: { 'content-type': 'application/json' } }) });
    const blessings = await client.load({ pathname: '/blessings/' });
    assert.equal(blessings.domains.some(row => row.kind === 'icon-presentation'), Boolean(content));
    const weapons = await client.load({ pathname: '/weapons/' });
    assert.equal(weapons.domains.some(row => row.kind === 'icon-presentation'), false);
    const manifest = JSON.parse(bundle.files.get(pointer.manifest_path.slice(1)));
    assert.equal(manifest.files.some(row => row.path === 'domains/icon-presentation.json'), Boolean(content));
  }
});
