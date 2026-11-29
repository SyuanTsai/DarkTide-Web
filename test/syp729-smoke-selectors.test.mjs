import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderSharedPage } from '../web/shared-render.mjs';
import { WEAPON_FAMILY_ENTRY_SELECTOR } from '../scripts/smoke-selectors.mjs';

class Element {
  constructor(tag) { this.tagName = tag; this.childNodes = []; this.attributes = {}; this.dataset = {}; this.className = ''; this.value = ''; this.events = new Map(); }
  classList = { add: () => {}, remove: () => {} };
  append(...nodes) { this.childNodes.push(...nodes); }
  replaceChildren(...nodes) { this.childNodes = nodes; this.value = ''; }
  set textContent(value) { this.value = String(value); this.childNodes = []; }
  get textContent() { return this.value + this.childNodes.map(node => node.textContent).join(''); }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(key, value) { this.events.set(key, value); }
  focus() {}
  querySelector(tag) { return all(this).find(node => node.tagName === tag) ?? null; }
}
const all = root => [root, ...root.childNodes.flatMap(all)];

function render(familyDocument) {
  const previous = globalThis.document;
  globalThis.document = { head: new Element('head'), createElement: tag => new Element(tag),
    createElementNS: (_namespace, tag) => new Element(tag), querySelector: () => null, querySelectorAll: () => [] };
  try {
    const main = new Element('main');
    const entries = [{ id: 'one', family: 'a', name: { zh: '型號一', origin: 'official' } }];
    const domains = [{ kind: 'weapons-index', document: { items: entries } }];
    if (familyDocument) domains.push({ kind: 'weapon-families', document: familyDocument });
    renderSharedPage({ main, buildMeta: new Element('p'), url: new URL('https://example.test/weapons/'),
      result: { sourceData: true, manifest: { gameVersion: 'v', dataRevision: 'a'.repeat(64) }, versions: [], domains } });
    return main;
  } finally { globalThis.document = previous; }
}

function select(root, selector) {
  const alternatives = selector.split(',').map(part => part.trim());
  const matches = (node, ancestors, part) => {
    const classSelector = /^(\w+)\.([\w-]+)$/.exec(part);
    if (classSelector) return node.tagName === classSelector[1] && node.className.split(/\s+/).includes(classSelector[2]);
    const descendantSelector = /^(\w+)\[([\w-]+)="([^"]+)"\] (\w+)$/.exec(part);
    assert.ok(descendantSelector, `unsupported selector: ${part}`);
    return node.tagName === descendantSelector[4] && ancestors.some(parent =>
      parent.tagName === descendantSelector[1] && parent.attributes[descendantSelector[2]] === descendantSelector[3]);
  };
  const found = [];
  const visit = (node, ancestors) => {
    if (alternatives.some(part => matches(node, ancestors, part))) found.push(node);
    for (const child of node.childNodes) visit(child, [...ancestors, node]);
  };
  visit(root, []);
  return found;
}

// Scenario: A classified weapon family is rendered on the grouped index.
// Purpose: The deployed smoke can enter a family on the grouped layout.
test('UnitT10_grouped_index_selector_opens_family', () => {
  const main = render({ schemaVersion: '1.0.0', category: 'weapon-families', gameVersion: 'v',
    families: { a: { name: '遠程族', kind: 'ranged' } } });
  const matches = select(main, WEAPON_FAMILY_ENTRY_SELECTOR);
  assert.ok(matches.length > 0);
  assert.match(matches[0].href, /^\/weapons\/\?family=/);
});

// Scenario: The optional family classification domain is absent.
// Purpose: The smoke still enters a family on the legacy card layout.
test('UnitT20_legacy_index_selector_opens_family', () => {
  const matches = select(render(null), WEAPON_FAMILY_ENTRY_SELECTOR);
  assert.ok(matches.length > 0);
  assert.match(matches[0].href, /^\/weapons\/\?family=/);
});

// Scenario: Inspect the source smoke entry-point implementation.
// Purpose: Prevent restoring the legacy-only locator or disconnecting the shared selector.
test('UnitT30_source_smoke_uses_exported_selector', async () => {
  const source = await readFile(new URL('../scripts/source-browser-smoke.mjs', import.meta.url), 'utf8');
  assert.ok(!source.includes(`locator('nav[aria-label="武器型號"] a')`));
  assert.match(source, /import\s*\{\s*WEAPON_FAMILY_ENTRY_SELECTOR\s*\}\s*from\s*['"]\.\/smoke-selectors\.mjs['"]/);
  assert.match(source, /locator\(WEAPON_FAMILY_ENTRY_SELECTOR\)/);
});
