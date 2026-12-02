/** Build the E7 bootstrap and consumer projection around the existing E6 artifact. */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { integratedImportsIn } from '../offline/build-v2.mjs';
import {
  assertNode22, check, createNewDirectory, digest, filesBelow, hashFiles, parsePairs, portable, writeNew,
} from '../offline/integrity.mjs';
import { buildE6Artifact } from './build-e6.mjs';
import { ENGINE_ARTIFACT_SCHEMA } from './e1-package.mjs';
import { E7_PROFILE, E7_VERSION, verifyE7Package } from './e7-package.mjs';

const repo = resolve(import.meta.dirname, '../..');
const documents = [
  'docs/contracts/ENGINE_E7_SDK_V01.md',
  'docs/contracts/ENGINE_E7_READ_MODEL_V01.md',
  'docs/contracts/engine-e7-read-model-v1.schema.json',
  'docs/contracts/examples/engine-e7-sdk-example.mjs',
];

function checkout() {
  const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + portable(repo), '-c', 'core.excludesFile=', ...args],
    { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return { revision: git('rev-parse', 'HEAD'), status: git('status', '--porcelain=v1', '--untracked-files=all') };
}

export async function buildE7Artifact({ outDir, sourceRevision, pilot = false }) {
  assertNode22();
  check(typeof pilot === 'boolean' && (pilot || /^[0-9a-f]{40}$/.test(sourceRevision ?? '')),
    'E7_EXPECTED_SOURCE_REVISION_REQUIRED');
  const before = checkout();
  check((!sourceRevision || sourceRevision === before.revision) && (pilot || before.status === ''),
    'E7_SOURCE_SNAPSHOT_REQUIRED');

  const ts = createRequire(join(repo, 'package.json'))('typescript');
  check(ts.version === '5.8.3', 'PINNED_TYPESCRIPT_REQUIRED');
  const root = await createNewDirectory(outDir);
  const base = await buildE6Artifact({ outDir: join(root, 'e6'), sourceRevision: before.revision, pilot });
  const inner = JSON.parse(await readFile(join(root, 'e6/engine-manifest.json'), 'utf8'));
  check(inner.sourceRevision === before.revision && inner.sourceState.workingTreeStatusSha256 === digest(before.status),
    'E7_SOURCE_SNAPSHOT_DRIFT');

  const path = file => 'scripts/engine/' + file;
  const projectionPath = path('e7-read-model.mjs');
  const projection = await readFile(join(repo, projectionPath), 'utf8');
  check(integratedImportsIn(projection, projectionPath, ts).every(specifier => specifier === './e6.mjs'),
    'E7_UNAPPROVED_RUNTIME_IMPORT');
  await writeNew(root, projectionPath, projection);
  await writeNew(root, path('e6.mjs'), "export * from '../../e6/scripts/engine/e6.mjs';\n");
  await writeNew(root, path('e7-read-model.d.mts'), await readFile(join(repo, path('e7-read-model.d.mts'))));
  await writeNew(root, 'engine.mjs', await readFile(join(repo, path('e7-package.mjs'))));
  await writeNew(root, path('e7-package.d.mts'), await readFile(join(repo, path('e7-package.d.mts'))));
  await writeNew(root, 'engine.d.mts', "export * from './scripts/engine/e7-package.mjs';\n");
  for (const name of documents) await writeNew(root, name, await readFile(join(repo, name)));
  await writeNew(root, 'package.json', JSON.stringify({
    name: '@manseryeok/engine-sdk-internal', version: E7_VERSION, type: 'module', private: true,
    engines: { node: '>=22 <23' }, exports: { '.': { types: './engine.d.mts', import: './engine.mjs' } },
  }, null, 2) + '\n');

  const after = checkout();
  check(after.revision === before.revision && after.status === before.status, 'E7_SOURCE_SNAPSHOT_DRIFT');
  const manifest = {
    schemaVersion: ENGINE_ARTIFACT_SCHEMA, profileId: E7_PROFILE, version: E7_VERSION, nodeMajor: 22,
    containsCalendarData: false, sourceRevision: inner.sourceRevision, sourceState: inner.sourceState,
    buildMode: pilot ? 'PILOT' : 'FIXED_SOURCE_REVISION', acceptedDataPackSha256: inner.acceptedDataPackSha256,
    e6ManifestSha256: base.manifestSha256, releaseStatus: inner.releaseStatus, files: await hashFiles(root, await filesBelow(root)),
  };
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const manifestSha256 = digest(bytes);
  await writeNew(root, 'engine-manifest.json', bytes);
  await verifyE7Package(root, manifestSha256);
  return { sourceRevision: manifest.sourceRevision, workingTreeDirty: manifest.sourceState.workingTreeDirty,
    buildMode: manifest.buildMode, manifestSha256, e6ManifestSha256: base.manifestSha256, files: manifest.files.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const options = parsePairs(process.argv.slice(2), ['--source-revision', '--out', '--pilot']);
    check(!options['--pilot'] || options['--pilot'] === 'true', 'E7_PILOT_ARGUMENT');
    const result = await buildE7Artifact({ outDir: options['--out'], sourceRevision: options['--source-revision'],
      pilot: options['--pilot'] === 'true' });
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
