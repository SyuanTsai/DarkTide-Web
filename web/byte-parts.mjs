// Transport-only byte parts. A logical file larger than PART_BYTES is emitted
// as ordered raw-byte parts next to its logical path; readers fetch every part,
// concatenate them and verify the logical size and SHA-256 before decoding.
// The logical document, its identity and its hash never change.
export const MAX_EMITTED_FILE_BYTES = 512 * 1024;
export const PART_BYTES = MAX_EMITTED_FILE_BYTES;
export const MAX_PARTS = 9999;

const BASE_PATH = /^(.*[^/])\.json$/;

export function partPath(path, index) {
  const base = BASE_PATH.exec(typeof path === 'string' ? path : '')?.[1];
  if (!base || !Number.isSafeInteger(index) || index < 1 || index > MAX_PARTS) throw new Error('Invalid byte part path');
  return `${base}.part-${String(index).padStart(4, '0')}.bin`;
}

// Returns [] when the file is emitted whole, otherwise every part with its
// relative path, byte offset and byte length.
export function partLayout(path, totalBytes, partBytes = PART_BYTES) {
  if (!Number.isSafeInteger(totalBytes) || totalBytes < 0 || !Number.isSafeInteger(partBytes) || partBytes < 1) throw new Error('Invalid byte part layout');
  if (totalBytes <= partBytes) return [];
  const count = Math.ceil(totalBytes / partBytes);
  if (count > MAX_PARTS) throw new Error('Too many byte parts');
  return Array.from({ length: count }, (_, i) => ({
    index: i + 1,
    path: partPath(path, i + 1),
    offset: i * partBytes,
    sizeBytes: Math.min(partBytes, totalBytes - i * partBytes),
  }));
}

// Returns [[name, bytes], ...]: the logical file itself, or its parts.
export function splitIntoParts(path, bytes, partBytes = PART_BYTES) {
  const layout = partLayout(path, bytes.length, partBytes);
  if (!layout.length) return [[path, bytes]];
  return layout.map(part => [part.path, bytes.subarray(part.offset, part.offset + part.sizeBytes)]);
}

export function joinParts(chunks, totalBytes) {
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset + chunk.length > totalBytes) throw new Error('Byte parts exceed the logical size');
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== totalBytes) throw new Error('Byte parts do not match the logical size');
  return bytes;
}
