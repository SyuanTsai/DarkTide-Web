export const WEAPONS_INDEX_PATH = 'domains/weapons-index.json';

export function weaponSeriesId(modelId) {
  return modelId.replace(/_p\d+$/, '');
}

export function weaponSeriesIndex(files, index, gameVersion) {
  const fail = detail => { throw new Error('Invalid weapon series index: ' + detail); };
  if (index?.schemaVersion !== '1.0.0' || index.category !== 'weapons-index'
      || index.gameVersion !== gameVersion || !Array.isArray(index.items)
      || !index.families || typeof index.families !== 'object' || Array.isArray(index.families)) {
    fail('identity or classification');
  }
  const rows = new Map();
  let indexes = 0;
  for (const row of files) {
    if (row.kind === 'weapons-index' && row.path === WEAPONS_INDEX_PATH && row.dependencies?.length === 0) {
      indexes++;
    } else if (row.kind === 'weapon-family' && /^domains\/weapons\/[A-Za-z0-9._-]{1,40}-[a-f0-9]{16}\.json$/.test(row.path)
        && row.dependencies?.length === 0 && !rows.has(row.path)) {
      rows.set(row.path, row);
    } else if (['weapons-index', 'weapon-family', 'weapons', 'weapon-families'].includes(row.kind)
        || /^domains\/(?:weapons\/|weapons(?:-index)?\.json$|weapon-families\.json$)/.test(row.path)) {
      fail('domain descriptor ' + row.path);
    }
  }
  if (indexes !== 1) fail('expected one weapons-index domain');

  const byId = new Map();
  const byModel = new Map();
  const bySeries = new Map();
  const byPath = new Map();
  for (const item of index.items) {
    const { id, family, mark, seriesId, path } = item ?? {};
    if (typeof id !== 'string' || !id || byId.has(id) || typeof family !== 'string' || !family
        || typeof mark !== 'string' || !mark || !seriesId || seriesId !== weaponSeriesId(family) || !rows.has(path)) {
      fail('invalid mark or shard ' + id);
    }
    const seriesPath = bySeries.get(seriesId);
    if (seriesPath && seriesPath !== path) fail('multiple shard paths for ' + seriesId);
    if (!byPath.has(path)) byPath.set(path, { seriesId, items: new Map() });
    const mapping = byPath.get(path);
    if (mapping.seriesId !== seriesId) fail('multiple series in ' + path);
    mapping.items.set(id, item);
    bySeries.set(seriesId, path);
    byId.set(id, item);
    byModel.set(family, item);
  }
  if (byPath.size !== rows.size) fail('unreferenced shard');
  for (const family of Object.keys(index.families)) {
    if (!byModel.has(family)) fail('classification for unknown model ' + family);
  }
  return { rows, byId, byModel, byPath };
}

export function assertWeaponSeriesItems(document, mapping, gameVersion) {
  const fail = () => { throw new Error('Invalid weapon series contents: ' + mapping.seriesId); };
  if (document?.seriesId !== mapping.seriesId || document.category !== 'weapons' || document.gameVersion !== gameVersion
      || !Array.isArray(document.items) || document.items.length !== mapping.items.size) fail();
  const seen = new Set();
  for (const item of document.items) {
    const indexed = mapping.items.get(item?.id);
    if (!indexed || seen.has(item.id) || item.values?.family !== indexed.family || item.values?.mark !== indexed.mark) fail();
    seen.add(item.id);
  }
}
