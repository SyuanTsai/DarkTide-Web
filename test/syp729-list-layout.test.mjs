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

function renderWeapons(document = buildWeapons(), query = '') {
  const main = new IconElement('main');
  renderSharedPage({ main, buildMeta: new IconElement('p'), url: new URL(`https://example.test/weapons/?${query}`), result: {
    sourceData: true, manifest: { gameVersion: '1.13.4', dataRevision: 'a'.repeat(64) }, versions: [],
    domains: [{ kind: 'weapons-index', document: { items: weaponItems.map(entry => ({ ...entry, family: entry.values.family })) } },
      { kind: 'icon-presentation', document }, { kind: 'weapon-family', document: { schemaVersion: '1.0.0', items: weaponItems } }],
  } });
  return { main, nodes: all(main), nav: main.childNodes.find(node => node.attributes['aria-label'] === '武器型號') };
}

const has = (n, c) => n.className.split(' ').includes(c);
const assertCredit = (main, preceding) => {
  const credits = all(main).filter(n => n.className === 'asset-credit');
  assert.equal(credits.length, 1);
  assert.equal(main.childNodes[main.childNodes.indexOf(preceding) + 1], credits[0]);
  assert.equal(credits[0].href, 'https://darktide.gameslantern.com/');
  assert.equal(credits[0].textContent, '圖示素材來源：Games Lantern');
};
const assertFallback = card => {
  const [fallback, image] = all(card).find(n => has(n, 'entry-icon')).childNodes;
  assert.equal(image.src, media);
  assert.equal(image.dataset.iconSource, 'media-assets');
  image.events.get('error')();
  assert.equal(image.dataset.iconSource, 'games-lantern');
  assert.equal(image.src, gl(card.tagName === 'a' ? 'weapon' : 'variant'));
  image.events.get('error')();
  assert.equal(image.dataset.iconSource, 'fallback');
  assert.equal(fallback.attributes['aria-hidden'], 'true');
  assert.ok(!Object.hasOwn(fallback.attributes, 'hidden'));
  assert.equal(image.srcWrites.length, 2);
};
const assertLink = (a, nameClass, expected) => {
  assert.equal(a.tagName, 'a');
  assert.equal(all(a).filter(n => n.tagName === 'a').length, 1);
  assert.equal(a.childNodes.length, 2);
  const icons = all(a).filter(n => n.tagName === 'span' && has(n, 'entry-icon'));
  const names = all(a).filter(n => n.tagName === 'span' && has(n, nameClass));
  assert.equal(icons.length, 1);
  assert.equal(names.length, 1);
  assert.ok(a.childNodes.includes(icons[0]));
  assert.ok(a.childNodes.includes(names[0]));
  assert.equal(names[0].textContent, expected);
  assert.ok(!Object.hasOwn(a.attributes, 'aria-label'));
  assert.ok(!Object.hasOwn(a.attributes, 'title'));
};
// Scenario: Weapon index contains families with and without images.
// Purpose: Keep each accessible card as one link with its icon and name.
test('UnitT10_武器首頁卡片結構與裝飾圖', () => {
  const { main, nav } = renderWeapons();
  assert.ok(has(nav, 'weapon-family-grid'));
  assert.equal(nav.childNodes.length, 4);
  nav.childNodes.forEach((a, i) => {
    assert.ok(has(a, 'source-skill-link') && has(a, 'weapon-family-card'));
    assertLink(a, 'weapon-family-name', ['z-一型', 'a-一型', '無圖-一型', 'é-一型'][i]);
    const images = all(a).filter(n => n.tagName === 'img');
    if (i === 2) {
      assert.equal(images.length, 0);
      assert.equal(all(a).filter(n => n.tagName === 'svg' && n.attributes['aria-hidden'] === 'true').length, 1);
    } else { assert.equal(images.length, 1); assert.equal(images[0].alt, ''); }
  });
  assertCredit(main, nav);
  assertFallback(nav.childNodes[0]);
});
// Scenario: Family and ID routes render navigation alongside details.
// Purpose: Preserve compact navigation while treating its icons as decorative.
test('UnitT20_武器家族與型號頁維持緊湊導覽', () => {
  for (const query of ['family=z', `id=${encodeURIComponent(weaponItems[0].id)}`]) {
    const { nav } = renderWeapons(buildWeapons(), query);
    assert.ok(!has(nav, 'weapon-family-grid'));
    for (const a of nav.childNodes) {
      assert.ok(!has(a, 'weapon-family-card'));
      for (const image of all(a).filter(n => n.tagName === 'img')) assert.equal(image.alt, '');
    }
  }
});
// Scenario: Blessings have mapped and unmapped icons.
// Purpose: Preserve a single accessible link and the original credit and fallback.
test('UnitT30_祝福小卡結構署名與降級', () => {
  const nodes = render();
  const list = nodes.find(n => n.tagName === 'ul' && has(n, 'blessing-card-list'));
  assert.ok(list);
  assert.equal(list.childNodes.length, items.length);
  list.childNodes.forEach((row, i) => {
    assert.equal(row.tagName, 'li');
    assert.ok(has(row, 'shared-entry') && has(row, 'blessing-card'));
    assert.equal(row.childNodes.length, 1);
    assert.equal(all(row).filter(n => n.tagName === 'a').length, 1);
    assertLink(row.childNodes[0], 'blessing-card-name', items[i].name.zh);
    for (const image of all(row).filter(n => n.tagName === 'img')) assert.equal(image.alt, '');
  });
  const main = nodes[0];
  assertCredit(main, list);
  assertFallback(list.childNodes[0]);
});
function blocks(text) {
  const found = [];
  let start = 0;
  while (start < text.length) {
    const open = text.indexOf('{', start);
    if (open < 0) break;
    let depth = 1, end = open + 1;
    while (end < text.length && depth) { if (text[end] === '{') depth++; if (text[end] === '}') depth--; end++; }
    assert.equal(depth, 0);
    found.push({ selector: text.slice(start, open).trim().replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: text.slice(open + 1, end - 1) });
    start = end;
  }
  return found;
}
const rule = (text, selector) => blocks(text).find(b => b.selector === selector)?.body ?? '';
// Scenario: Inspect top-level and 760px CSS blocks independently.
// Purpose: Detect missing responsive columns, image proportions and compact icon size.
test('UnitT40_CSS_卡片欄數與圖片尺寸', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../web/style.css', import.meta.url), 'utf8');
  assert.match(rule(css, '.weapon-family-grid'), /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(10rem,\s*1fr\)\)/);
  assert.match(rule(css, '.weapon-family-card .entry-icon'), /aspect-ratio:\s*740\s*\/\s*640/);
  assert.match(rule(css, '.shared-entry-list.blessing-card-list'), /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(rule(css, '.blessing-card .entry-icon'), /width:\s*3rem/);
  const mobile = blocks(css).filter(b => b.selector === '@media (max-width: 760px)').map(b => b.body).join('\n');
  assert.match(rule(mobile, '.weapon-family-grid'), /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(rule(mobile, '.shared-entry-list.blessing-card-list'), /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
});
