import { compareUtf8 } from '../static/common.mjs';

export function buildWeaponFamilies({ published, weapons, terms, gameVersion }) {
  const families = {};
  for (const family of [...new Set((weapons?.items ?? []).map(item => item.values.family))].sort(compareUtf8)) {
    const row = published?.weapons?.find(item => item.weapon_id === family);
    if (!row || !['melee', 'ranged'].includes(row.kind) || row.kind !== row.category) {
      console.warn(`weapon-families: invalid or missing classification for ${family}`);
      continue;
    }
    const term = terms?.items?.find(item => item.id === `darktide:term:weapon-type:${family}`);
    const contentName = typeof row.name_zh_tw === 'string' ? row.name_zh_tw.trim() : '';
    const termName = typeof term?.name?.zh === 'string' ? term.name.zh.replace(/^\*+\s*/, '').trim() : '';
    families[family] = { name: contentName || termName || null, kind: row.kind };
  }
  return { schemaVersion: '1.0.0', gameVersion, category: 'weapon-families', families };
}
