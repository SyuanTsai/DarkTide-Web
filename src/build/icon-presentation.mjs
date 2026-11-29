import { compareUtf8 } from '../static/common.mjs';
import { buildIconAssets } from './icon-assets.mjs';

export function buildIconPresentation({ published, blessings, gameVersion }) {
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
  return { schemaVersion: '1.0.0', gameVersion, category: 'icon-presentation', blessings: icons };
}
