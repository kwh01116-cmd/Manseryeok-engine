import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildE7Artifact } from '../scripts/engine/build-e7.mjs';
import { runE7Package, verifyE7Package } from '../scripts/engine/e7-package.mjs';

test('E7 restores a relocatable code-only package, checks its pin, and rejects tampered code before data access', async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'manse-e7-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const source = join(tmp, 'code'), target = join(tmp, 'restored');
  await assert.rejects(buildE7Artifact({ outDir: source }), /E7_EXPECTED_SOURCE_REVISION_REQUIRED/);
  const { manifestSha256: pin } = await buildE7Artifact({ outDir: source, pilot: true });
  const manifest = await verifyE7Package(source, pin);
  assert.equal(manifest.containsCalendarData, false);
  assert.ok(manifest.files.some(file => file.path === 'e6/engine-manifest.json'));
  await assert.rejects(runE7Package(source, ['restore', '--manifest-sha', pin, '--out', join(source, 'nested')]),
    /E7_OVERLAPPING_PATHS/);
  await runE7Package(source, ['restore', '--manifest-sha', pin, '--out', target]);
  assert.deepEqual(await verifyE7Package(target, pin), manifest);
  const { openEngineSdk } = await import(pathToFileURL(join(target, 'engine.mjs')).href);
  const dataDirectory = join(tmp, 'missing-data');
  await assert.rejects(openEngineSdk({ manifestSha256: '0'.repeat(64), dataDirectory }), /E7_MANIFEST_PIN_MISMATCH/);
  const payload = 'scripts/engine/e7-read-model.mjs';
  await appendFile(join(target, payload), '\nthrow Error("unverified code executed");\n');
  await assert.rejects(openEngineSdk({ manifestSha256: pin, dataDirectory }), /(?:E7|E1)_.*(?:CHANGED|MISMATCH)/);
  await appendFile(join(target, 'engine-manifest.json'), '\n');
  await assert.rejects(verifyE7Package(target, pin), /E7_MANIFEST_PIN_MISMATCH/);
});
