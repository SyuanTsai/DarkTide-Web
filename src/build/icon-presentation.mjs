import { compareUtf8 } from '../static/common.mjs';
import { buildIconAssets } from './icon-assets.mjs';

export function buildIconPresentation({ published, blessings, weapons, gameVersion }) {
  const { byId } = buildIconAssets(published);
  const variantAssets = new Map();
  for (const variant of published?.variants ?? []) {
    if (variant.asset_ids?.length && !variantAssets.has(variant.variant_id)) {
      variantAssets.set(variant.variant_id, variant.asset_ids[0]);
    }
  }
  const blessingAssets = new Map();
  for (const blessing of [...(published?.blessings ?? [])].sort((a, b) => compareUtf8(a.blessing_id, b.blessing_id))) {
    if (!blessing.asset_ids?.length) continue;
    for (const key of blessing.variant_ids ?? []) {
      if (!blessingAssets.has(key)) blessingAssets.set(key, blessing.asset_ids[0]);
    }
  }
  const icons = {};
  for (const { id, key } of [...blessings.items].sort((a, b) => compareUtf8(a.id, b.id))) {
    const assetId = variantAssets.has(key) ? variantAssets.get(key) : blessingAssets.get(key);
    const icon = byId.get(assetId);
    if (icon) icons[id] = icon;
  }
  const weaponAssets = new Map();
  for (const weapon of published?.weapons ?? []) {
    if (weapon.asset_ids?.length && !weaponAssets.has(weapon.weapon_id)) {
      weaponAssets.set(weapon.weapon_id, weapon.asset_ids[0]);
    }
  }
  const markAssets = new Map();
  for (const mark of [...(published?.marks ?? [])].sort((a, b) => compareUtf8(a.mark_id, b.mark_id))) {
    if (mark.asset_ids?.length && !markAssets.has(mark.weapon_id)) {
      markAssets.set(mark.weapon_id, mark.asset_ids[0]);
    }
  }
  const weaponIcons = {};
  const families = [...new Set((weapons?.items ?? []).map(item => item.values.family))].sort(compareUtf8);
  for (const family of families) {
    const assetId = weaponAssets.has(family) ? weaponAssets.get(family) : markAssets.get(family);
    const icon = byId.get(assetId);
    if (icon) weaponIcons[family] = icon;
  }
  return { schemaVersion: '1.0.0', gameVersion, category: 'icon-presentation', blessings: icons, weapons: weaponIcons };
}
