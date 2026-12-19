import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validatePublishedContent } from '../src/published/contract.mjs';

const content = JSON.parse(readFileSync(new URL('../content/published/content.json', import.meta.url), 'utf8'));
const assets = new Map(content.assets.map(asset => [asset.asset_id, asset]));
const placeholderFamilies = new Set(['transonic_knife_p1', 'transonic_sword_p1']);
// Families added in 1.14.3 have no published mastery icon yet, so they use defaults.
const newFamilies1143 = new Set(['chainsword_2h_p2', 'combatsword_p4', 'combatsword_shield_p1', 'crossbow_p1', 'flamer_pistol_p1', 'maul_2h_p1', 'meltagun_p1']);
const removedAssets = ['github-7bb974343e7f0310c4ddcb5a6eb70cc53f12a36d5604b3c3cb01a3028ce7c6ce', 'github-381a74c29cc32e3635de36038b00844c5fdc68e18a21b088553875671e93c484'];
const sha256 = value => createHash('sha256').update(value).digest('hex');

// Scenario: The published package references all verified remote icons.
// Purpose: Prevent missing hashes, unsupported media, or an attachment identity mismatch.
test('UnitT10_published_icons_have_verified_remote_metadata', () => {
  assert.equal(content.assets.length, 847);
  for (const asset of content.assets) {
    assert.equal(asset.path, null, asset.asset_id);
    assert.match(asset.sha256, /^[a-f0-9]{64}$/, asset.asset_id);
    assert.ok(['image/png', 'image/webp'].includes(asset.media_type), asset.asset_id);
    assert.equal(asset.asset_id, 'github-' + sha256(asset.source_url));
  }
  assert.equal(content.game_version, '1.13.1');
});

// Scenario: Two placeholder families and the seven 1.14.3 families use defaults while other families have mastery icons.
// Purpose: Keep all 77 families and 144 marks consistent with their verified icons or defaults.
test('UnitT20_weapon_families_and_marks_share_mastery_icons', () => {
  assert.equal(content.weapons.length, 77);
  assert.equal(content.marks.length, 144);
  const weapons = new Map(content.weapons.map(weapon => [weapon.weapon_id, weapon]));
  for (const weapon of content.weapons) {
    if (placeholderFamilies.has(weapon.weapon_id) || newFamilies1143.has(weapon.weapon_id)) {
      assert.deepEqual(weapon.asset_ids, [], weapon.weapon_id);
      continue;
    }
    assert.equal(weapon.asset_ids.length, 1, weapon.weapon_id);
    const asset = assets.get(weapon.asset_ids[0]);
    assert.ok(asset, weapon.weapon_id);
    assert.match(asset.attribution.href, /^https:\/\/gameslantern\.com\/storage\/sites\/darktide\/exporter\/content\/ui\/textures\/icons\/weapons\/masteries\/[a-z0-9_]+\.png$/);
    assert.equal(asset.media_type, 'image/png');
  }
  for (const mark of content.marks) assert.deepEqual(mark.asset_ids, weapons.get(mark.weapon_id).asset_ids, mark.mark_id);
});

// Scenario: Placeholder assets are removed while the combined family retains its icon.
// Purpose: Prevent orphan assets and protect the valid combined family icon.
test('UnitT25_placeholder_assets_are_removed_and_combined_family_retains_icon', () => {
  for (const id of removedAssets) assert.equal(assets.has(id), false, id);
  const combined = content.weapons.find(weapon => weapon.weapon_id === 'transonic_sword_transonic_knife_p1');
  assert.deepEqual(combined.asset_ids, ['github-c55613d8a2f482dc5a9251f784d8ba499f0084a6acd48aca4ba17474f6052351']);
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
