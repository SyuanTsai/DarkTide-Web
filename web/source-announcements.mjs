// SYP-740: announcements are published as one index plus one shard per announcement.
// The list page reads only the index; a detail page reads the index and exactly one shard.
export const ANNOUNCEMENTS_INDEX_PATH = 'domains/announcements-index.json';
export const ANNOUNCEMENT_SHARD_PATH = /^domains\/announcements\/[A-Za-z0-9._-]{1,40}-[a-f0-9]{16}\.json$/;

// The shard filename prefix is the last ID segment (the dated slug), bounded like other shard paths.
export function announcementShardPrefix(announcementId) {
  return announcementId.split(':').pop().replace(/[^A-Za-z0-9._-]/gu, '_').slice(0, 40) || 'announcement';
}

// Index rows carry only what the list page shows; heading is the list-title fallback for untitled items.
export function projectAnnouncementIndexItem(item, path) {
  const heading = item?.title === undefined ? item?.blocks?.find?.(block => block?.kind === 'heading')?.text : undefined;
  return {
    announcementId: item?.announcementId,
    scope: item?.scope,
    ...(item?.title === undefined ? {} : { title: item.title }),
    ...(heading === undefined ? {} : { heading }),
    ...(item?.gameReleaseId === undefined ? {} : { gameReleaseId: item.gameReleaseId }),
    publishedOn: item?.publishedOn,
    revision: item?.revision,
    source: { kind: item?.source?.kind, locator: item?.source?.locator, sha256: item?.source?.sha256 },
    path,
  };
}

// Reject the retired monolith and any malformed announcement descriptor.
export function assertAnnouncementDescriptors(files) {
  let indexes = 0;
  for (const row of files) {
    const isIndex = row.kind === 'announcements-index';
    if (row.kind === 'announcements' || row.path === 'domains/announcements.json'
        || isIndex !== (row.path === ANNOUNCEMENTS_INDEX_PATH)
        || (row.kind === 'announcement') !== ANNOUNCEMENT_SHARD_PATH.test(row.path)
        || (row.kind !== 'announcement' && String(row.path).startsWith('domains/announcements/'))
        || ((isIndex || row.kind === 'announcement') && row.dependencies?.length !== 0)) {
      throw new Error('Invalid announcement domain descriptor: ' + row.path);
    }
    if (isIndex) indexes++;
  }
  if (indexes > 1) throw new Error('Expected at most one announcements-index domain');
  if (indexes === 0 && files.some(row => row.kind === 'announcement')) throw new Error('Announcement shards require an announcements-index domain');
}

// Same bijection rules as skillShardRows: unique IDs and paths, every path listed, no unreferenced shard.
export function announcementShardRows(files, index) {
  assertAnnouncementDescriptors(files);
  if (index?.category !== 'announcements-index' || !Array.isArray(index.items)) throw new Error('Invalid announcement index');
  const rows = new Map(files.filter(row => row.kind === 'announcement').map(row => [row.path, row]));
  const ids = new Set();
  const paths = new Set();
  for (const item of index.items) {
    const { announcementId: id, path } = item ?? {};
    if (typeof id !== 'string' || !id || ids.has(id) || paths.has(path) || !rows.has(path)) throw new Error('Invalid announcement index');
    ids.add(id);
    paths.add(path);
  }
  if (paths.size !== rows.size) throw new Error('Invalid announcement index');
  return rows;
}

// A shard must hold exactly the announcement its index row describes.
export function announcementShardMatches(document, indexItem) {
  return document?.category === 'announcements' && Array.isArray(document.items) && document.items.length === 1
    && document.items[0]?.announcementId === indexItem.announcementId
    && JSON.stringify(projectAnnouncementIndexItem(document.items[0], indexItem.path)) === JSON.stringify(indexItem);
}
