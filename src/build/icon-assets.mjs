import { isGamesLanternSkillImageUrl, isMediaAssetsAttachmentUrl } from '../../web/skill-presentation.mjs';

export function buildIconAssets(published) {
  const byHref = new Map();
  const byId = new Map();
  for (const { asset_id, attribution, source_url } of published?.assets ?? []) {
    if (!isGamesLanternSkillImageUrl(attribution?.href)) continue;
    const text = attribution.text;
    const icon = {
      src: attribution.href,
      creditHref: attribution.href,
      creditText: typeof text === 'string' && text.trim() ? text : '圖示 © Games Lantern',
      ...(isMediaAssetsAttachmentUrl(source_url) ? { mediaSrc: source_url } : {}),
    };
    if (!byHref.has(attribution.href)) byHref.set(attribution.href, icon);
    if (typeof asset_id === 'string' && !byId.has(asset_id)) byId.set(asset_id, icon);
  }
  return { byHref, byId };
}
