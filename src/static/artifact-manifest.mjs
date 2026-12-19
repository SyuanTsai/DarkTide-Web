import { assertExactKeys, jsonBytes, parseJson, sha256 } from './common.mjs';
import { PART_BYTES, partLayout, splitIntoParts } from '../../web/byte-parts.mjs';

export const ARTIFACT_MANIFEST_PATH = 'artifact-manifest.json';
// When the schema 1 artifact manifest is larger than one part, artifact-manifest.json
// becomes a small schema 2 index and the schema 1 bytes are emitted as raw-byte parts.
const INDEX_FIELDS = ['schema_version', 'package_kind', 'build_id', 'data_revision', 'size_bytes', 'sha256', 'part_bytes'];

function fail(message) { throw new Error(message); }

/** Emitted files for one schema 1 artifact manifest: the manifest itself, or an index plus parts. */
export function artifactManifestFiles(manifest) {
  const bytes = jsonBytes(manifest);
  if (bytes.length <= PART_BYTES) return new Map([[ARTIFACT_MANIFEST_PATH, bytes]]);
  const files = new Map(splitIntoParts(ARTIFACT_MANIFEST_PATH, bytes));
  files.set(ARTIFACT_MANIFEST_PATH, jsonBytes({
    schema_version: 2, package_kind: manifest.package_kind, build_id: manifest.build_id, data_revision: manifest.data_revision,
    size_bytes: bytes.length, sha256: sha256(bytes), part_bytes: PART_BYTES,
  }));
  return files;
}

/** File names that store the artifact manifest, derived from its index bytes. */
export function artifactManifestStorageNames(indexBytes) {
  const index = parseJson(indexBytes, ARTIFACT_MANIFEST_PATH);
  if (index?.schema_version !== 2) return [ARTIFACT_MANIFEST_PATH];
  assertExactKeys(index, INDEX_FIELDS, 'artifact manifest index');
  if (!Number.isSafeInteger(index.size_bytes) || !Number.isSafeInteger(index.part_bytes) || index.part_bytes < 1 ||
      index.size_bytes <= index.part_bytes || typeof index.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(index.sha256)) {
    fail('artifact manifest index is invalid');
  }
  return [ARTIFACT_MANIFEST_PATH, ...partLayout(ARTIFACT_MANIFEST_PATH, index.size_bytes, index.part_bytes).map(part => part.path)];
}

/** Read the schema 1 artifact manifest from a name -> bytes map, reassembling parts when indexed. */
export function readArtifactManifest(files) {
  const indexBytes = files.get(ARTIFACT_MANIFEST_PATH);
  if (!indexBytes) fail('static artifact is missing ' + ARTIFACT_MANIFEST_PATH);
  const names = artifactManifestStorageNames(indexBytes);
  if (names.length === 1) return { manifest: parseJson(indexBytes, ARTIFACT_MANIFEST_PATH), names };
  const index = parseJson(indexBytes, ARTIFACT_MANIFEST_PATH);
  const layout = partLayout(ARTIFACT_MANIFEST_PATH, index.size_bytes, index.part_bytes);
  const chunks = layout.map(part => {
    const bytes = files.get(part.path);
    if (!bytes || bytes.length !== part.sizeBytes) fail('artifact manifest part is missing or has the wrong size: ' + part.path);
    return bytes;
  });
  const bytes = Buffer.concat(chunks);
  if (bytes.length !== index.size_bytes || sha256(bytes) !== index.sha256) fail('artifact manifest parts do not match the index');
  const manifest = parseJson(bytes, ARTIFACT_MANIFEST_PATH);
  if (manifest?.schema_version !== 1 || manifest.package_kind !== index.package_kind ||
      manifest.build_id !== index.build_id || manifest.data_revision !== index.data_revision) {
    fail('artifact manifest parts do not match the index identity');
  }
  return { manifest, names };
}
