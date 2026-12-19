import { MAX_EMITTED_FILE_BYTES } from '../../web/byte-parts.mjs';

export { MAX_EMITTED_FILE_BYTES };

/** Fail when any emitted file is larger than MAX_EMITTED_FILE_BYTES; lists every offender. No file is exempt. */
export function assertEmittedFileSizes(files) {
  const offenders = [];
  for (const [name, bytes] of files) {
    if (bytes.length > MAX_EMITTED_FILE_BYTES) offenders.push(`${name} (${bytes.length} bytes > ${MAX_EMITTED_FILE_BYTES})`);
  }
  if (offenders.length) throw new Error(`emitted files exceed the per-file size limit: ${offenders.join(', ')}`);
}
