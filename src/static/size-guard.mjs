import { MAX_EMITTED_FILE_BYTES } from '../../web/byte-parts.mjs';
import { MAX_OUTPUT_FILE_BYTES } from '../build/transport.mjs';

export { MAX_EMITTED_FILE_BYTES };

// The only exception: the raw /source-data/ mirror keeps the 20 MiB raw-byte
// shards and the <= 25 MiB legacy JSON that the pinned browser-extension
// loader requires (fixed PART_BYTES of 20 MiB, every non-final shard exactly
// 20 MiB, at most two shards). Shrinking these shards breaks that loader.
export const RAW_SOURCE_MIRROR_FILE = /^source-data\/[^/]+\/(?:skills|weapons|blessings|terms)(?:\.json|\.part-[0-9]{4}\.bin)$/;

export function emittedFileLimit(name, { rawMirrorMaxBytes = MAX_OUTPUT_FILE_BYTES } = {}) {
  return RAW_SOURCE_MIRROR_FILE.test(name) ? rawMirrorMaxBytes : MAX_EMITTED_FILE_BYTES;
}

/** Fail when any emitted file is larger than its limit; lists every offender. */
export function assertEmittedFileSizes(files, options = {}) {
  const offenders = [];
  for (const [name, bytes] of files) {
    const limit = emittedFileLimit(name, options);
    if (bytes.length > limit) offenders.push(`${name} (${bytes.length} bytes > ${limit})`);
  }
  if (offenders.length) throw new Error(`emitted files exceed the per-file size limit: ${offenders.join(', ')}`);
}
