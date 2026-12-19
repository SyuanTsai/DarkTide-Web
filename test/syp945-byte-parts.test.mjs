import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_EMITTED_FILE_BYTES, PART_BYTES, joinParts, partLayout, partPath, splitIntoParts } from '../web/byte-parts.mjs';
import { artifactManifestFiles, readArtifactManifest } from '../src/static/artifact-manifest.mjs';
import { assertEmittedFileSizes } from '../src/static/size-guard.mjs';
import { buildSourceSite } from '../src/build/build.mjs';
import { verifySourceStaticFiles } from '../src/build/verify.mjs';
import { readDomainBytes } from '../src/build/site-data.mjs';
import { verifyStaticPackage } from '../src/static/verify.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { jsonBytes, sha256 } from '../src/static/common.mjs';
import { collectFiles } from './syp391-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

// Scenario: Byte layouts at, below and above the part size.
// Purpose: Split only above one part, with ordered derived names, and reassemble exactly.
test('UnitT10_byte_part_layout_is_derived_from_size_only', () => {
  assert.equal(PART_BYTES, 512 * 1024);
  assert.equal(MAX_EMITTED_FILE_BYTES, PART_BYTES);
  assert.deepEqual(partLayout('domains/a.json', PART_BYTES), []);
  assert.deepEqual(partLayout('domains/a.json', PART_BYTES + 1).map(({ path, offset, sizeBytes }) => [path, offset, sizeBytes]), [
    ['domains/a.part-0001.bin', 0, PART_BYTES], ['domains/a.part-0002.bin', PART_BYTES, 1],
  ]);
  assert.equal(partPath('domains/weapons/x-0123456789abcdef.json', 12), 'domains/weapons/x-0123456789abcdef.part-0012.bin');
  assert.throws(() => partPath('domains/a.bin', 1), /Invalid byte part path/);
  assert.throws(() => partLayout('domains/a.json', 10 * 9999 + 1, 10), /Too many byte parts/);
  const bytes = Buffer.from(Array.from({ length: 25 }, (_, i) => i));
  const parts = splitIntoParts('x/doc.json', bytes, 10);
  assert.deepEqual(parts.map(([name, value]) => [name, value.length]), [['x/doc.part-0001.bin', 10], ['x/doc.part-0002.bin', 10], ['x/doc.part-0003.bin', 5]]);
  assert.deepEqual(Buffer.from(joinParts(parts.map(([, value]) => value), 25)), bytes);
  assert.throws(() => joinParts(parts.slice(0, 2).map(([, value]) => value), 25), /logical size/);
  assert.deepEqual(splitIntoParts('x/doc.json', bytes, 25), [['x/doc.json', bytes]]);
});

// Scenario: An artifact manifest above one part, then a tampered or missing part.
// Purpose: Emit a small index plus parts that reassemble to the identical schema 1 manifest, and fail closed.
test('UnitT20_artifact_manifest_splits_into_an_index_and_parts', () => {
  const small = { schema_version: 1, package_kind: 'fixture', build_id: 'a'.repeat(64), data_revision: 'b'.repeat(64), files: [] };
  assert.deepEqual([...artifactManifestFiles(small).keys()], ['artifact-manifest.json']);
  const files = Array.from({ length: 6000 }, (_, i) => ({ path: `data/x/file-${String(i).padStart(5, '0')}.json`, size_bytes: i, sha256: sha256(String(i)) }));
  const large = { ...small, files };
  const emitted = artifactManifestFiles(large);
  assert.ok(emitted.size > 2);
  assert.doesNotThrow(() => assertEmittedFileSizes(emitted));
  const index = JSON.parse(emitted.get('artifact-manifest.json'));
  assert.deepEqual(Object.keys(index), ['schema_version', 'package_kind', 'build_id', 'data_revision', 'size_bytes', 'sha256', 'part_bytes']);
  assert.equal(index.schema_version, 2);
  assert.equal(index.size_bytes, jsonBytes(large).length);
  const read = readArtifactManifest(emitted);
  assert.deepEqual(read.manifest, large);
  assert.deepEqual(read.names, [...emitted.keys()].sort());
  const tampered = new Map(emitted); const name = read.names[1];
  const flipped = Buffer.from(emitted.get(name)); flipped[0] ^= 1; tampered.set(name, flipped);
  assert.throws(() => readArtifactManifest(tampered), /do not match the index/);
  const missing = new Map(emitted); missing.delete(read.names.at(-1));
  assert.throws(() => readArtifactManifest(missing), /part is missing/);
});

// Scenario: The size guard sees files at and above the limit.
// Purpose: Report every offender with its size; files at the limit pass.
test('UnitT30_size_guard_lists_every_oversized_file', () => {
  assert.doesNotThrow(() => assertEmittedFileSizes([['a.json', Buffer.alloc(PART_BYTES)]]));
  assert.throws(() => assertEmittedFileSizes([['a.json', Buffer.alloc(PART_BYTES + 1)], ['ok.json', Buffer.alloc(1)], ['data/b.bin', Buffer.alloc(PART_BYTES + 2)]]),
    /a\.json \(524289 bytes > 524288\), data\/b\.bin \(524290 bytes > 524288\)$/);
});

async function buildFixture(t) {
  const temp = await mkdtemp(path.join(root, '.static-build-staging-syp945-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  for (const name of ['web', 'content/history', 'content/authoring/v2', 'content/reference']) await cp(path.join(root, name), path.join(temp, name), { recursive: true });
  await buildSourceSite({ root: temp, sourceData: path.join(root, 'test/fixtures/source-data'), fixture: true });
  const files = await collectFiles(path.join(temp, 'dist'));
  const version = JSON.parse(files.get('version.json'));
  const pointer = version.game_releases.find(row => row.game_version === version.game_version);
  const manifest = JSON.parse(files.get(pointer.manifest_path.slice(1)));
  return { temp, files, version, pointer, manifest, prefix: `data/${pointer.data_revision}/` };
}

const serve = (files, requests = []) => async url => {
  requests.push(url);
  const bytes = files.get(url.slice(1));
  if (!bytes) return new Response('missing', { status: 404, headers: { 'content-type': 'text/plain' } });
  return new Response(bytes, { headers: { 'content-type': url.endsWith('.bin') ? 'application/octet-stream' : 'application/json; charset=utf-8' } });
};

// Scenario: A fixture build contains a /data/ document above one part (announcements).
// Purpose: Emit only parts, keep the logical row identity, and let the browser client fetch and reassemble the same document.
test('InterT40_split_domain_is_reassembled_by_the_client_and_verifier', async t => {
  const { files, version, pointer, manifest, prefix } = await buildFixture(t);
  const row = manifest.files.find(file => file.kind === 'announcements');
  assert.ok(row.sizeBytes > PART_BYTES, 'fixture announcements exceed one part');
  assert.equal(row.partBytes, PART_BYTES);
  assert.ok(!files.has(prefix + row.path), 'the logical file is not emitted');
  const layout = partLayout(row.path, row.sizeBytes, row.partBytes);
  for (const part of layout) assert.equal(files.get(prefix + part.path).length, part.sizeBytes);
  for (const file of manifest.files.filter(file => file.sizeBytes <= PART_BYTES)) {
    assert.ok(!Object.hasOwn(file, 'partBytes') && files.has(prefix + file.path), file.path);
  }
  const logical = readDomainBytes(files, prefix, row).bytes;
  assert.equal(sha256(logical), row.sha256);

  const requests = [];
  const client = createSourceClient({ build: version, fetchImpl: serve(files, requests) });
  const result = await client.load({ pathname: '/announcements/' });
  assert.deepEqual(result.domains.find(domain => domain.kind === 'announcements').document, JSON.parse(logical));
  assert.deepEqual(requests.filter(url => url.includes('/domains/announcements')).sort(), layout.map(part => `/${prefix}${part.path}`).sort());

  // Tampered part: the client and the verifier both reject it.
  const tampered = new Map(files); const last = prefix + layout.at(-1).path;
  const flipped = Buffer.from(files.get(last)); flipped[0] ^= 1; tampered.set(last, flipped);
  await assert.rejects(createSourceClient({ build: version, fetchImpl: serve(tampered) }).load({ pathname: '/announcements/' }), /hash mismatch/);
  assert.throws(() => verifySourceStaticFiles(tampered, version), /domain bytes mismatch/);
  // A part served as JSON is rejected by the client.
  const wrongType = async url => new Response(files.get(url.slice(1)), { headers: { 'content-type': 'application/json' } });
  await assert.rejects(createSourceClient({ build: version, fetchImpl: wrongType }).load({ pathname: '/announcements/' }), /Source data unavailable/);
  // Missing part, or the logical file emitted next to its parts.
  const missing = new Map(files); missing.delete(last);
  assert.throws(() => verifySourceStaticFiles(missing, version), /domain parts mismatch/);
  const extra = new Map(files); extra.set(prefix + row.path, logical);
  assert.throws(() => verifySourceStaticFiles(extra, version), /unexpected output file/);
  assert.ok(pointer);
});

// Scenario: Verify the emitted fixture package directory end to end.
// Purpose: Every emitted file, the raw /source-data/ mirror included, stays within the per-file limit and verifies cleanly.
test('InterT50_fixture_package_respects_the_emitted_file_limit', async t => {
  const { temp, files } = await buildFixture(t);
  await verifyStaticPackage(path.join(temp, 'dist'));
  for (const [name, bytes] of files) assert.ok(bytes.length <= MAX_EMITTED_FILE_BYTES, name);
});

// Scenario: The size guard sees raw /source-data/ mirror names above the limit.
// Purpose: The raw mirror has no exemption any more.
test('UnitT31_size_guard_has_no_raw_mirror_exemption', () => {
  for (const name of ['source-data/9.9.1/skills.json', 'source-data/9.9.1/weapons.part-0001.bin', 'source-data/9.9.1/terms.manifest.json']) {
    assert.throws(() => assertEmittedFileSizes([[name, Buffer.alloc(PART_BYTES + 1)]]), /per-file size limit/, name);
    assert.doesNotThrow(() => assertEmittedFileSizes([[name, Buffer.alloc(PART_BYTES)]]), name);
  }
});
