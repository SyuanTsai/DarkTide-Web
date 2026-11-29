import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validatePublishedContent } from '../src/published/contract.mjs';

const content = JSON.parse(readFileSync(new URL('../content/published/content.json', import.meta.url), 'utf8'));
const assets = new Map(content.assets.map(asset => [asset.asset_id, asset]));
const sha256 = value => createHash('sha256').update(value).digest('hex');

// Scenario: The published package references all verified remote icons.
// Purpose: Prevent missing hashes, unsupported media, or an attachment identity mismatch.
test('UnitT10_published_icons_have_verified_remote_metadata', () => {
  assert.equal(content.assets.length, 849);
  for (const asset of content.assets) {
    assert.equal(asset.path, null, asset.asset_id);
    assert.match(asset.sha256, /^[a-f0-9]{64}$/, asset.asset_id);
    assert.ok(['image/png', 'image/webp'].includes(asset.media_type), asset.asset_id);
    assert.equal(asset.asset_id, 'github-' + sha256(asset.source_url));
  }
  assert.equal(content.game_version, '1.13.1');
});

// Scenario: Every weapon family has one mastery icon and every mark belongs to a family.
// Purpose: Keep all 70 weapon and 135 mark pages on their family's verified PNG.
test('UnitT20_weapon_families_and_marks_share_mastery_icons', () => {
  assert.equal(content.weapons.length, 70);
  assert.equal(content.marks.length, 135);
  const weapons = new Map(content.weapons.map(weapon => [weapon.weapon_id, weapon]));
  for (const weapon of content.weapons) {
    assert.equal(weapon.asset_ids.length, 1, weapon.weapon_id);
    const asset = assets.get(weapon.asset_ids[0]);
    assert.ok(asset, weapon.weapon_id);
    assert.match(asset.attribution.href, /^https:\/\/gameslantern\.com\/storage\/sites\/darktide\/exporter\/content\/ui\/textures\/icons\/weapons\/masteries\/[a-z0-9_]+\.png$/);
    assert.equal(asset.media_type, 'image/png');
  }
  for (const mark of content.marks) assert.deepEqual(mark.asset_ids, weapons.get(mark.weapon_id).asset_ids, mark.mark_id);
});

// Scenario: Metadata and weapon icons are added to the pre-existing attachment set.
// Purpose: Lock all 779 original asset identities, source URLs, attribution, and ordering.
test('UnitT30_existing_icon_sources_and_attribution_are_unchanged', () => {
  const existing = content.assets.filter(asset => !asset.attribution.href.includes('/weapons/masteries/'));
  assert.equal(existing.length, 779);
  const identity = existing.map(({ asset_id, source_url, attribution }) => ({ asset_id, source_url, attribution }));
  assert.equal(sha256(JSON.stringify(identity)), '4d7a6fcfe6cebbe15e7f1135e5ebaa6c369624f74f0b81a884263d3b50a15996');
});

// Scenario: The activated Hit & Run blessing uses the already published weapon_trait_053 icon.
// Purpose: Cover the approved shared icon and keep quickloader as the only blessing without an asset.
test('UnitT40_hit_and_run_activated_shares_icon_and_only_quickloader_lacks_one', () => {
  const blessings = new Map(content.blessings.map(blessing => [blessing.blessing_id, blessing]));
  assert.equal(content.blessings.length, 167);
  assert.deepEqual(blessings.get('hit-and-run-activated').asset_ids, blessings.get('hit-and-run').asset_ids);
  assert.deepEqual(content.blessings.filter(blessing => blessing.asset_ids.length === 0).map(blessing => blessing.blessing_id), ['quickloader']);
});

// Scenario: The complete published content is validated with no local asset byte map.
// Purpose: Exercise the migrated data through the production contract.
test('InterT50_published_icon_content_satisfies_contract', () => {
  assert.doesNotThrow(() => validatePublishedContent(content));
});
