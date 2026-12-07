import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { validateAnnouncement } from '../../web/shared-view.mjs';

export async function loadAnnouncements(root) {
  const authoringRoot = path.join(root, 'content/authoring/v2');
  const batchRoot = path.join(authoringRoot, 'official-announcements');
  const batches = (await readdir(batchRoot, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && /^\d{8}$/.test(entry.name))
    .map(entry => entry.name).sort();
  const files = [path.join(authoringRoot, 'w15/announcement-candidate.json'),
    ...batches.map(batch => path.join(batchRoot, batch, 'announcements.json'))];
  const items = [];
  for (const file of files) {
    const batch = JSON.parse(await readFile(file, 'utf8'));
    for (const item of batch.announcements) items.push(Object.fromEntries(
      ['announcementId', 'scope', 'title', 'publishedOn', 'revision', 'source', 'blocks', 'assets'].map(key => [key, item[key]])));
  }
  const siteBatch = await readFile(path.join(authoringRoot, 'site-announcements.json'), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (siteBatch !== null) {
    for (const item of JSON.parse(siteBatch).announcements) {
      if (item.scope !== 'site') throw new Error('site announcement batch contains a different scope');
      validateAnnouncement(item);
      items.push(item);
    }
  }
  items.sort((a, b) => a.announcementId < b.announcementId ? -1 : 1);
  if (new Set(items.map(x => x.announcementId)).size !== items.length) throw new Error('duplicate announcement id');
  return { category: 'announcements', items };
}
