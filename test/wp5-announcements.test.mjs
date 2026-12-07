import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadAnnouncements } from '../src/build/announcements.mjs';
import { fileURLToPath } from 'node:url';
import { announcementsNewestFirst } from '../web/shared-render.mjs';
import { validateAnnouncement } from '../web/shared-view.mjs';
import { jsonBytes, sha256 } from '../src/static/common.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
function assertNewestFirst(ordered) {
  assert.ok(ordered.length > 0);
  const dates = ordered.map(item => item.publishedOn).sort();
  assert.equal(ordered[0].publishedOn, dates.at(-1));
  assert.equal(ordered.at(-1).publishedOn, dates[0]);
  for (let i = 1; i < ordered.length; i++) {
    const [prev, cur] = [ordered[i - 1], ordered[i]];
    assert.ok(prev.publishedOn > cur.publishedOn || (prev.publishedOn === cur.publishedOn && prev.announcementId > cur.announcementId), cur.announcementId);
  }
}
// Scenario: Sort real announcements and newer synthetic posts. Purpose: verify ordering without depending on a particular announcement.
test('UnitT30_公告列表依發布日期倒序且同日依ID倒序', async () => {
  const actual = await loadAnnouncements(root);
  const originalIds = actual.items.map(item => item.announcementId);
  assertNewestFirst(announcementsNewestFirst(actual.items));
  assert.deepEqual(actual.items.map(item => item.announcementId), originalIds);
  const latest = actual.items.map(item => item.publishedOn).sort().at(-1);
  const next = new Date(Date.parse(`${latest}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const newer = { ...actual.items[0], publishedOn: next, announcementId: 'synthetic:z' };
  const sameDay = { ...newer, announcementId: 'synthetic:a' };
  const ordered = announcementsNewestFirst([...actual.items, sameDay, newer]);
  assertNewestFirst(ordered);
  assert.deepEqual(ordered.slice(0, 2).map(item => item.announcementId), [newer.announcementId, sameDay.announcementId]);
});
// Scenario: Swap two adjacent posts with different dates. Purpose: reject an inverted date order.
test('UnitT31_日期倒序錯誤時排序檢查失敗', () => {
  const ordered = [{ publishedOn: '2026-01-03', announcementId: 'a' }, { publishedOn: '2026-01-02', announcementId: 'b' }, { publishedOn: '2026-01-01', announcementId: 'c' }, { publishedOn: '2025-12-31', announcementId: 'd' }];
  [ordered[1], ordered[2]] = [ordered[2], ordered[1]];
  assert.throws(() => assertNewestFirst(ordered));
});
// Scenario: Swap two same-day posts. Purpose: reject an inverted ID order.
test('UnitT32_同日ID倒序錯誤時排序檢查失敗', () => {
  const ordered = [{ publishedOn: '2026-01-02', announcementId: 'a' }, { publishedOn: '2026-01-01', announcementId: 'a' }, { publishedOn: '2026-01-01', announcementId: 'b' }, { publishedOn: '2025-12-31', announcementId: 'a' }];
  assert.throws(() => assertNewestFirst(ordered));
});
const project = x=>{const text={announcementId:x.announcementId}; const walk=(v,p)=>{if(Array.isArray(v))v.forEach((r,i)=>walk(r,p+'['+i+']'));else if(v&&typeof v==='object')for(const [k,r]of Object.entries(v)){if(typeof r==='string'&&/^(?:text|title|alt|caption|label|heading)$/.test(k))text[p?p+'.'+k:k]=r;else if(r&&typeof r==='object')walk(r,p?p+'.'+k:k);}};walk(x,'');return text;};
const NEW_IDS = [
  'official:darktide:announcement:2026-11-05-expeditions-map-layout-update',
  'official:darktide:announcement:2026-11-10-teaser-trailer',
  'official:darktide:announcement:2026-11-12-grandfathers-gifts-event',
  'official:darktide:announcement:2026-11-12-sisters-novitiate-announcement',
  'official:darktide:announcement:2026-11-16-sisters-novitiate-class-design',
  'official:darktide:announcement:2026-11-19-sisters-novitiate-weapons'
];
// Scenario: Load the Web authoring batches without compose. Purpose: preserve the earlier eight announcements unchanged.
test('UnitT10_既有八筆公告ID與顯示欄位維持不變', async () => {
  const actual = await loadAnnouncements(root);
  const expected = JSON.parse(await readFile(new URL('./fixtures/wp5/announcements-expected.json', import.meta.url)));
  assert.match(expected.source.sha256, /^[a-f0-9]{64}$/);
  const expectedIds = new Set(expected.items.map(item => item.announcementId));
  const earlier = actual.items.filter(item => expectedIds.has(item.announcementId));
  assert.deepStrictEqual(earlier.map(project), expected.items);
  assert.ok(actual.items.length >= 14);
});
// Scenario: Load the official batches. Purpose: preserve the published additions and enforce official translation provenance.
test('UnitT20_保留20261125六筆ID且官方公告符合通用條件', async () => {
  const actual = await loadAnnouncements(root);
  const added = actual.items.filter(item => NEW_IDS.includes(item.announcementId));
  assert.deepStrictEqual(added.map(item => item.announcementId), NEW_IDS);
  for (const item of actual.items.filter(item => item.scope !== 'site')) {
    assert.equal(item.scope, 'official-document');
    assert.match(item.source.locator, /^https:\/\/forums\.fatsharkgames\.com\/t\/[\w-]+\/\d+$/);
    assert.match(item.source.sha256, /^[a-f0-9]{64}$/);
    assert.match(item.title, /[一-鿿]/);
    const assetIds = new Set(item.assets.map(asset => asset.assetId));
    const blockIds = [];
    const checkLinks = inline => {
      for (const part of inline ?? []) {
        if (part.kind !== 'link') continue;
        // Earlier records also cross-link to the site's migrated announcement routes.
        assert.match(part.href, /^(?:https:\/\/|\/announcements\/\?id=official%3Adarktide%3Aannouncement%3A[\w.-]+$)/);
      }
    };
    const visit = block => {
      blockIds.push(block.blockId);
      if (block.kind === 'image') assert.ok(assetIds.has(block.assetRef.assetId), block.blockId);
      checkLinks(block.inline);
      for (const child of block.blocks ?? []) visit(child);
      for (const listItem of block.items ?? []) visitListItem(listItem);
    };
    const visitListItem = item => {
      blockIds.push(item.blockId);
      checkLinks(item.inline);
      for (const child of item.children ?? []) visitListItem(child);
    };
    item.blocks.forEach(visit);
    assert.equal(new Set(blockIds).size, blockIds.length, item.announcementId + ' block ids must be unique');
    for (const asset of item.assets) assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    for (const [field, value] of Object.entries(project(item))) {
      if (!/text$/.test(field) || value.length < 40) continue;
      assert.match(value, /[一-鿿]/, item.announcementId + ' ' + field + ' must be translated');
    }
  }
});

// Scenario: Build the announcement list with an independently authored supplement.
// Purpose: keep the site-owner record and its content digest valid in the existing announcement view.
test('UnitT25_載入獨立站方補充公告並保留內容來源', async () => {
  const actual = await loadAnnouncements(root);
  const siteItems = actual.items.filter(item => item.scope === 'site');
  const supplement = siteItems.find(item => item.announcementId === 'site:darktide:announcement:2026-12-07-blight-marks-havoc');
  assert.ok(supplement, 'the Blight Marks and Havoc supplement is included');
  assert.match(supplement.title, /瘟疫印記與浩劫模式/);
  for (const item of siteItems) {
    assert.equal(validateAnnouncement(item).source.kind, 'site-owner');
    assert.equal(item.source.sha256, sha256(jsonBytes({ title: item.title, blocks: item.blocks })));
  }
});
