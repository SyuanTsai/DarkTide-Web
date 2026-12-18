import { isDeepStrictEqual } from 'node:util';
import { createTransport, verifyTransport, MAX_SOURCE_CATEGORY_BYTES, MAX_SOURCE_VERSION_BYTES } from './transport.mjs';
import { jsonBytes, sha256, safeRelativePath, compareUtf8 } from '../static/common.mjs';
import { buildGameChangesDomain } from './game-changes.mjs';
import { buildSkillPresentation } from './skill-presentation.mjs';
import { buildWeaponFamilies } from './weapon-families.mjs';
import { buildIconPresentation } from './icon-presentation.mjs';
import { isSourceDomainPath, MAX_SOURCE_MANIFEST_BYTES } from '../../web/source-client.mjs';
import { WEAPONS_INDEX_PATH, assertWeaponSeriesItems, weaponSeriesId, weaponSeriesIndex } from '../../web/source-weapon-series.mjs';
import { ANNOUNCEMENTS_INDEX_PATH, announcementShardMatches, announcementShardPrefix, announcementShardRows, assertAnnouncementDescriptors, projectAnnouncementIndexItem } from '../../web/source-announcements.mjs';
// Same per-file limit as scripts/content/contract-release.mjs (MAX_DOMAIN_BYTES).
export const MAX_DOMAIN_BYTES = 16 * 1024 * 1024;
export function validateTermRules(sidecar) {
  const rules = sidecar?.rules?.rules;
  if (sidecar?.schemaVersion !== '1.0.0' || !sidecar.provenance || !Array.isArray(rules) || rules.length !== 7 || new Set(rules.map(r => r?.ruleId)).size !== 7 || !rules.every(r => r && ['ruleId','sourceText','targetText'].every(k => typeof r[k] === 'string' && r[k].length > 0))) throw new Error('Invalid term-rules sidecar');
  return sidecar;
}
export function boundedShardPaths(category, values, hash = value => sha256(Buffer.from(value, 'utf8'))) {
  const paths = new Map(); const owners = new Map();
  for (const value of values) {
    const prefix = value.replace(/[^A-Za-z0-9._-]/gu, '_').slice(0, 40);
    const path = `domains/${category}/${prefix}-${hash(value).slice(0, 16)}.json`;
    if (!isSourceDomainPath(path)) throw new Error(`Invalid ${category} shard path for ${value}: ${path}`);
    if (owners.has(path)) throw new Error(`${category} shard filename collision: ${owners.get(path)} and ${value}`);
    owners.set(path, value); paths.set(value, path);
  }
  return paths;
}

export function validateSkillShardRows(rows) {
  const indexPath = 'domains/skills-index.json';
  if (rows.filter(row => row.kind === 'skills-index').length !== 1) throw new Error('Expected one skills-index domain');
  for (const row of rows) {
    const shardPath = /^domains\/skills\/[A-Za-z0-9._-]{0,40}-[a-f0-9]{16}\.json$/.test(row.path);
    if (row.kind === 'skills' || row.path === 'domains/skills.json'
        || (row.kind === 'skills-index') !== (row.path === indexPath)
        || (row.kind === 'skill' ? !shardPath : row.path.startsWith('domains/skills/'))
        || ((row.kind === 'skills-index' || row.kind === 'skill') && row.dependencies?.length !== 0)) {
      throw new Error('Invalid skill domain descriptor: ' + row.path);
    }
  }
}

export function projectSkillIndexItem(item, path) {
  const { archetype, tree, nodeType } = item.values ?? {};
  const { effect, effectOrigin } = item.explanation ?? {};
  const sourceNameKey = item.source?.text?.keys?.name ?? null;
  if (sourceNameKey !== null && typeof sourceNameKey !== 'string') throw new Error('Invalid skill source name key for ' + item.id);
  return {
    id: item.id,
    ...(item.key === undefined ? {} : { key: item.key }),
    name: item.name,
    sourceNameKey,
    official: { zh: item.official?.zh ?? null },
    explanation: { effect: effect ?? null, ...(effectOrigin === undefined ? {} : { effectOrigin }) },
    values: {
      ...(archetype === undefined ? {} : { archetype }),
      ...(tree === undefined ? {} : { tree }),
      ...(nodeType === undefined ? {} : { nodeType }),
    },
    path,
  };
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateSkillShardMapping(rows, readDomain) {
  const index = readDomain('domains/skills-index.json');
  if (!Array.isArray(index?.items)) throw new Error('Invalid skill shard index items');
  const ids = new Set();
  const shards = new Set(rows.filter(row => row.kind === 'skill').map(row => row.path));
  for (const item of index.items) {
    const { id, path } = item ?? {};
    if (typeof id !== 'string' || !id || ids.has(id)) throw new Error('Invalid skill shard index ID: ' + id);
    ids.add(id);
    if (!shards.delete(path) || boundedShardPaths('skills', [id]).get(id) !== path) {
      throw new Error('Invalid skill shard path for ' + id + ': ' + path);
    }
    const shard = readDomain(path);
    const skill = Array.isArray(shard?.items) && shard.items.length === 1 ? shard.items[0] : null;
    if (skill?.id !== id || !isObject(skill.name) || !isObject(skill.values)) {
      throw new Error('Invalid skill shard contents for ' + id + ': ' + path);
    }
    if (!isDeepStrictEqual(item, projectSkillIndexItem(skill, path))) {
      throw new Error('Invalid skill shard index projection for ' + id + ': ' + path);
    }
  }
  if (shards.size) throw new Error('Invalid skill shard: unreferenced path ' + shards.values().next().value);
}

export function announcementShardPaths(ids, hash = value => sha256(Buffer.from(value, 'utf8'))) {
  const paths = new Map(); const owners = new Map();
  for (const id of ids) {
    const path = `domains/announcements/${announcementShardPrefix(id)}-${hash(id).slice(0, 16)}.json`;
    if (!isSourceDomainPath(path)) throw new Error(`Invalid announcement shard path for ${id}: ${path}`);
    if (owners.has(path)) throw new Error(`announcement shard filename collision: ${owners.get(path)} and ${id}`);
    owners.set(path, id); paths.set(id, path);
  }
  return paths;
}

// Build-side check of the announcement split: descriptors, index-to-shard bijection, path derivation and projection.
export function validateAnnouncementShardMapping(rows, readDomain) {
  assertAnnouncementDescriptors(rows);
  if (!rows.some(row => row.kind === 'announcements-index')) return;
  const index = readDomain(ANNOUNCEMENTS_INDEX_PATH);
  announcementShardRows(rows, index);
  const expected = announcementShardPaths(index.items.map(item => item.announcementId));
  for (const item of index.items) {
    if (expected.get(item.announcementId) !== item.path) throw new Error('Invalid announcement shard path for ' + item.announcementId + ': ' + item.path);
    const shard = readDomain(item.path);
    if (!announcementShardMatches(shard, item) || !isDeepStrictEqual(item, projectAnnouncementIndexItem(shard.items[0], item.path))) {
      throw new Error('Invalid announcement shard contents for ' + item.announcementId + ': ' + item.path);
    }
  }
}

export function weaponFamilyPaths(families, hash) {
  return boundedShardPaths('weapons', families, hash);
}

function projectWeaponIndexItem(item, seriesId, path) {
  return { id: item.id, name: item.name, family: item.values.family, mark: item.values.mark, seriesId, path };
}

export function validateWeaponSeriesMapping(rows, readDomain, sourceWeapons) {
  const index = readDomain(WEAPONS_INDEX_PATH);
  const { byId, byPath } = weaponSeriesIndex(rows, index, sourceWeapons.gameVersion);
  const { items, ...sourceFields } = sourceWeapons;
  const sourceItems = new Map(items.map(item => [item.id, item]));
  if (sourceItems.size !== items.length || byId.size !== sourceItems.size) {
    throw new Error('Invalid weapon series coverage');
  }
  const paths = weaponFamilyPaths([...byPath.values()].map(mapping => mapping.seriesId));
  for (const [path, mapping] of byPath) {
    if (paths.get(mapping.seriesId) !== path) throw new Error('Invalid weapon series path: ' + path);
    const document = readDomain(path);
    assertWeaponSeriesItems(document, mapping, sourceWeapons.gameVersion);
    const { items: marks, seriesId, ...fields } = document;
    if (!isDeepStrictEqual(fields, sourceFields)) throw new Error('Invalid weapon series metadata: ' + path);
    for (const mark of marks) {
      if (!isDeepStrictEqual(mark, sourceItems.get(mark.id))
          || !isDeepStrictEqual(byId.get(mark.id), projectWeaponIndexItem(mark, seriesId, path))) {
        throw new Error('Invalid weapon series projection: ' + mark.id);
      }
    }
  }
}

function selectSkillNameReferences(reference, data) {
  if (!reference) return null;
  if (reference.schemaVersion !== '1.0.0' || typeof reference.gameVersion !== 'string'
    || typeof reference.textBatch !== 'string' || !/^[a-f0-9]{40}$/.test(reference.sourceCommit)
    || !isObject(reference.names)) throw new Error('Invalid skill name references');
  if (reference.gameVersion !== data.skills.gameVersion || reference.sourceCommit !== data.skills.sourceCommit
    || reference.textBatch !== data.skills.textBatch) return null;

  const defined = new Set([...data.skills.items, ...data.terms.items].map(item => item.source?.text?.keys?.name));
  const referenced = new Set();
  for (const item of data.skills.items) {
    for (const template of [item.official?.en, item.official?.zh]) {
      for (const [, parameter] of (template ?? '').matchAll(/\{([a-z0-9_]+):%s\}/g)) {
        const key = item.values?.params?.[parameter]?.value;
        if (typeof key === 'string' && !defined.has(key)) referenced.add(key);
      }
    }
  }

  const result = [];
  for (const [key, name] of Object.entries(reference.names)) {
    if (!/^loc_[a-z0-9_]+$/.test(key) || !isObject(name) || Object.keys(name).length !== 2
      || ![name.en, name.zh].every(value => typeof value === 'string' && value.trim() === value
        && value.length > 0 && !/[{}<>\r\n]/.test(value))) throw new Error('Invalid skill name reference: ' + key);
    if (referenced.has(key)) result.push([key, name]);
  }
  return result.length ? Object.fromEntries(result) : null;
}

export function buildSiteData({ source, announcements = null, frozen = {}, termRules = null, published = null,
  layoutsByVersion = {}, skillNameReferencesByVersion = {}, transportOptions }) {
  const files = new Map(); const pointers = [];
  for (const gameVersion of source.current.versions) {
    const categories = ['skills', 'weapons', 'blessings', 'terms'];
    const { maxCategoryBytes = MAX_SOURCE_CATEGORY_BYTES, maxVersionBytes = MAX_SOURCE_VERSION_BYTES } = transportOptions ?? {};
    let total = source.rawFiles.get('current.json').length;
    for (const category of categories) {
      const size = source.rawFiles.get(`${gameVersion}/${category}.json`).length;
      if (size > maxCategoryBytes) throw new Error(`source ${gameVersion}/${category} size ${size} bytes exceeds limit ${maxCategoryBytes} bytes`);
      total += size;
    }
    if (total > maxVersionBytes) throw new Error(`source ${gameVersion} skills, weapons, blessings, terms and current.json size ${total} bytes exceeds limit ${maxVersionBytes} bytes`);
    const data = source.dataByVersion[gameVersion];
    const domains = new Map(); const rows = [];
    const add = (kind, path, value, dependencies = []) => {
      safeRelativePath(path, 'Source-Data domain');
      const bytes = jsonBytes(value);
      if (bytes.length > MAX_DOMAIN_BYTES) throw new Error(`${path} exceeds ${MAX_DOMAIN_BYTES} bytes`);
      if (domains.has(path)) throw new Error(`duplicate domain path ${path}`);
      domains.set(path, bytes); rows.push({ kind, path, sizeBytes: bytes.length, sha256: sha256(bytes), dependencies });
    };
    add('terms', 'domains/terms.json', data.terms);
    const skillPaths = boundedShardPaths('skills', data.skills.items.map(item => item.id));
    const skillIndex = data.skills.items.map(item => {
      const path = skillPaths.get(item.id);
      add('skill', path, { ...data.skills, items: [item] });
      return projectSkillIndexItem(item, path);
    });
    const skillNameReferences = selectSkillNameReferences(skillNameReferencesByVersion[gameVersion], data);
    add('skills-index', 'domains/skills-index.json', {
      gameVersion, category: 'skills-index', schemaVersion: data.skills.schemaVersion, items: skillIndex,
      ...(skillNameReferences ? { nameReferences: skillNameReferences } : {}),
    });
    const layouts = layoutsByVersion[gameVersion];
    if ((published || layouts?.gameVersion === gameVersion) && data.skills) {
      const { document, warnings } = buildSkillPresentation({ published, skills: data.skills, gameVersion, layouts });
      for (const warning of warnings) console.warn(warning);
      add('skill-presentation', 'domains/skill-presentation.json', document);
    }
    if (published) add('icon-presentation', 'domains/icon-presentation.json', buildIconPresentation({ published, blessings: data.blessings, weapons: data.weapons, gameVersion }));
    if (termRules) add('term-rules', 'domains/term-rules.json', termRules);
    const models = new Map();
    for (const item of data.weapons.items) {
      const model = item.values.family;
      if (!models.has(model)) models.set(model, []);
      models.get(model).push(item);
    }
    const series = new Map();
    const modelIds = [...models.keys()].sort(compareUtf8);
    const seriesPaths = weaponFamilyPaths([...new Set(modelIds.map(weaponSeriesId))]);
    const weaponIndex = [];
    for (const model of modelIds) {
      const seriesId = weaponSeriesId(model);
      const path = seriesPaths.get(seriesId);
      if (!series.has(seriesId)) series.set(seriesId, []);
      for (const item of models.get(model)) {
        series.get(seriesId).push(item);
        weaponIndex.push(projectWeaponIndexItem(item, seriesId, path));
      }
    }
    for (const [seriesId, items] of series) {
      add('weapon-family', seriesPaths.get(seriesId), { ...data.weapons, seriesId, items });
    }
    const families = published ? buildWeaponFamilies({ published, weapons: data.weapons, terms: data.terms, gameVersion }).families : {};
    add('weapons-index', WEAPONS_INDEX_PATH, { schemaVersion: '1.0.0', gameVersion, category: 'weapons-index', families, items: weaponIndex });
    // The existing W08 split uses one blessing record per shard.
    const blessingIndex = [];
    const blessingPaths = boundedShardPaths('blessings', data.blessings.items.map(item => item.id));
    for (const item of data.blessings.items) {
      const path = blessingPaths.get(item.id);
      add('blessing', path, { ...data.blessings, items: [item] });
      blessingIndex.push({ id: item.id, name: item.name, ...(item.values.family ? { family: item.values.family, mark: item.values.mark } : {}), path });
    }
    add('blessings-index', 'domains/blessings-index.json', { gameVersion, category: 'blessings-index', items: blessingIndex });
    if (announcements) {
      const announcementPaths = announcementShardPaths(announcements.items.map(item => item.announcementId));
      const announcementIndex = announcements.items.map(item => {
        const path = announcementPaths.get(item.announcementId);
        add('announcement', path, { category: 'announcements', items: [item] });
        return projectAnnouncementIndexItem(item, path);
      });
      add('announcements-index', ANNOUNCEMENTS_INDEX_PATH, { category: 'announcements-index', items: announcementIndex });
    }
    const changes = buildGameChangesDomain({ versions: source.current.versions, dataByVersion: source.dataByVersion, gameVersion, frozen: frozen[gameVersion] });
    if (changes) add('game-changes', 'domains/game-changes.json', changes);
    rows.sort((a, b) => compareUtf8(a.path, b.path));
    const material = { schemaVersion: '3.1.0', gameVersion, source: { repository: 'SyuanTsai/DarkTide-Source-Data', commit: source.commit, dataSchemaVersion: data.skills.schemaVersion, textBatch: data.skills.textBatch }, files: rows };
    const dataRevision = sha256(jsonBytes(material));
    const manifest = { ...material, dataRevision };
    const manifestBytes = jsonBytes(manifest);
    if (manifestBytes.length > MAX_SOURCE_MANIFEST_BYTES) throw new Error('Source manifest exceeds the browser limit of ' + MAX_SOURCE_MANIFEST_BYTES + ' bytes');
    const prefix = `data/${dataRevision}/`;
    for (const [name, bytes] of domains) files.set(prefix + name, bytes);
    files.set(prefix + 'manifest.json', manifestBytes);
    pointers.push({ game_version: gameVersion, data_revision: dataRevision, manifest_path: `/${prefix}manifest.json`, manifest_sha256: sha256(manifestBytes) });
  }
  for (const [name, bytes] of source.rawFiles) {
    if (name === 'current.json') { files.set(`source-data/${name}`, bytes); continue; }
    const match = /^([^/]+)\/(skills|weapons|blessings|terms)\.json$/.exec(name);
    if (!match) throw new Error(`unexpected raw source path ${name}`);
    const [, version, category] = match;
    const transport = createTransport(version, category, bytes, transportOptions);
    if (!verifyTransport(transport.manifest, transport.files, version, category, transportOptions).equals(bytes)) throw new Error(`source bytes differ: ${name}`);
    files.set(`source-data/${version}/${category}.manifest.json`, jsonBytes(transport.manifest));
    for (const [part, value] of transport.files) files.set(`source-data/${version}/${part}`, value);
  }
  return { files, pointers, current: pointers.find(p => p.game_version === source.current.gameVersion) };
}
