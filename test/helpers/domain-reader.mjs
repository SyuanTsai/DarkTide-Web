import { readDomainBytes } from '../../src/build/site-data.mjs';

// Reads one logical /data/ domain document from built files, reassembling raw-byte parts.
export function readBuiltDomain(files, dataRevision, path) {
  const prefix = `data/${dataRevision}/`;
  const manifest = JSON.parse(files.get(prefix + 'manifest.json'));
  const row = manifest.files.find(file => file.path === path);
  if (!row) throw new Error('missing domain row ' + path);
  return JSON.parse(readDomainBytes(files, prefix, row).bytes);
}
