// Chinese display labels for raw entity field names and enum values on /mechanics/ detail pages.
// Only terms the project already has are mapped: the glossary in
// Warhammer-40-000-DARKTIDE-Mods/Referneces/Translation.md, or the official enemy names
// in the same Source-Data version. Anything else stays raw. The raw key is always rendered
// next to the label, so no source identifier is hidden.

/** Whole field names with a glossary term (glossary entry in the comment). */
export const ENTITY_FIELD_LABELS = Object.freeze({
  health: '生命值', // Health - 健康/生命值
  toughness: '韌性', // Toughness - 韌性
  hit_mass: '順劈目標', // Hit Mass - 順劈目標
  weakspot_damage: '弱點傷害', // Weakspot damage - 弱點傷害
  reload_speed: '裝填速度', // Reload Speed - 裝填速度
});

/**
 * Minion armor types (ArmorSettings.types). The game's own armour-type text keys
 * (loc_glossary_armour_type_*, loc_weapon_stats_display_*) tie each internal value to its
 * English term; the Chinese is the glossary's "Damage vs ..." short tag. void_shield and
 * player have no glossary term and stay raw.
 */
export const ENTITY_ARMOR_LABELS = Object.freeze({
  unarmored: '無護甲', // Damage vs Unarmoured - 無護甲敵人
  armored: '防彈護甲', // Damage vs Flak - 防彈護甲的敵人
  resistant: '不屈', // Damage vs Unyielding - 不屈的敵人
  berserker: '狂熱者', // Damage vs Maniacs - 狂熱者
  super_armor: '甲殼護甲', // Damage vs Carapace - 甲殼護甲的敵人
  disgustingly_resilient: '被感染', // Damage vs Infested - 被感染的敵人
});

/** Hit-zone weakspot types. Only the plain weakspot has a glossary term. */
export const ENTITY_WEAKSPOT_LABELS = Object.freeze({
  weakspot: '弱點', // Weakspot - 弱點
});

/** Breed tags with a glossary term for the same enemy group. */
export const ENTITY_TAG_LABELS = Object.freeze({
  elite: '精英', // Damage vs Elites - 精英
  special: '專家', // Specialist - 專家敵人（簡稱：專家）
  horde: '群怪', // Horde - 群怪
  roamer: '遊蕩', // Horde/Roamer - 群怪/遊蕩
  monster: '巨獸', // Monster - 巨獸
  captain: '連長', // Captain 連長
  sniper: '狙擊手', // Sniper - 狙擊手
  ogryn: '歐格林', // Ogryn - 歐格林
});

const ARMOR_FIELD = /(^|_)armor_(type|override)$/;
const WEAKSPOT_FIELD = /_weakspot_type$/;
const BREED_FIELD = /breed/;

/** Glossary label for a whole field name, or null. */
export function entityFieldLabel(field) {
  return Object.hasOwn(ENTITY_FIELD_LABELS, field) ? ENTITY_FIELD_LABELS[field] : null;
}

/** Official Chinese enemy names by breed key, from the same version's entities index. */
export function entityBreedNames(index) {
  const names = new Map();
  for (const item of index?.items ?? []) {
    if (item.category === 'enemies' && item.name?.origin === 'official' && item.name.zh) names.set(item.key, item.name.zh);
  }
  return names;
}

/** Label for one string value of a field, or null when the project has no term for it. */
export function entityEnumLabel(field, value, breedNames = new Map()) {
  if (typeof value !== 'string') return null;
  const from = table => Object.hasOwn(table, value) ? table[value] : null;
  if (ARMOR_FIELD.test(field)) return from(ENTITY_ARMOR_LABELS);
  if (WEAKSPOT_FIELD.test(field)) return from(ENTITY_WEAKSPOT_LABELS);
  if (field === 'tags') return from(ENTITY_TAG_LABELS);
  if (BREED_FIELD.test(field)) return breedNames.get(value) ?? null;
  return null;
}
