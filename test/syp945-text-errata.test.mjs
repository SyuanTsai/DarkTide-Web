import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSourceData } from '../src/build/source-data.mjs';
import { sourceItemPresentation } from '../web/shared-view.mjs';

const fixture = fileURLToPath(new URL('./fixtures/source-data-1.3/', import.meta.url));
const textErratum = (patch = {}) => ({ kind: 'text', locale: 'zh', official: 'x', corrected: '只有近戰擊殺會觸發。', sources: [{ path: 'scripts/example.lua', line: 1 }], ...patch });
async function load(version, change) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'text-errata-'));
  try {
    await cp(fixture, dir, { recursive: true });
    const file = path.join(dir, 'data', version, 'skills.json');
    const data = JSON.parse(await readFile(file));
    change(data.items[0]);
    await writeFile(file, JSON.stringify(data));
    return await loadSourceData({ directory: dir, fixture: true });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// Scenario: a 1.3.0 item carries a wording correction. Purpose: the loader accepts text errata without valueRefs.
test('SYP945 TE1 schema 1.3.0 accepts text errata', async () => {
  await load('0.0.1', item => { item.errata.push(textErratum()); });
});
// Scenario: the same entry in a 1.2.0 file. Purpose: older schema versions keep the numeric-only contract.
test('SYP945 TE2 schema 1.2.0 rejects text errata', async () => {
  await assert.rejects(load('0.0.0', item => { item.errata.push(textErratum()); }), /errata invalid/);
});
// Scenario: malformed text errata. Purpose: sources stay required and the correction must be non-empty.
test('SYP945 TE3 text errata still need sources and a correction', async () => {
  await assert.rejects(load('0.0.1', item => { item.errata.push(textErratum({ sources: [] })); }), /errata invalid/);
  await assert.rejects(load('0.0.1', item => { item.errata.push(textErratum({ corrected: '' })); }), /errata invalid/);
  await assert.rejects(load('0.0.1', item => { item.errata.push({ ...textErratum(), kind: 'other' }); }), /errata invalid/);
});
// Scenario: numeric errata in 1.3.0 still require valueRefs. Purpose: the text kind does not loosen numeric errata.
test('SYP945 TE4 numeric errata still require valueRefs', async () => {
  await assert.rejects(load('0.0.1', item => { const { kind, ...numeric } = textErratum(); item.errata.push(numeric); }), /errata invalid/);
});
// Scenario: presentation of an item with text errata. Purpose: the kind reaches the renderer so it can show the correction itself.
test('SYP945 TE5 presentation keeps the erratum kind', () => {
  const item = { id: 'darktide:skill:x:y', name: { zh: '名', en: 'N', origin: 'official' }, official: { zh: '效果', en: null },
    explanation: { effect: '效果', conditions: '', calculation: '', notes: '', extra: '' }, errata: [textErratum()], values: {} };
  assert.equal(sourceItemPresentation(item, '1.3.0').errata[0].kind, 'text');
});
