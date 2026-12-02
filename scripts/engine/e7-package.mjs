/** Trusted E7 SDK bootstrap, installed as engine.mjs. */
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const E7_PROFILE = 'ENGINE-PARITY-E7-V01';
export const E7_VERSION = '0.1.0';
const manifestName = 'engine-manifest.json';
const e6Entry = 'e6/engine.mjs';
const verifierPath = 'e6/e5/e3/e2/e1/engine.mjs';
const load = (root, path) => import(pathToFileURL(join(root, path)).href);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (condition, code) => { if (!condition) throw new Error(code); };
const importedCodePins = new Map();

async function readRegular(path) {
  const info = await lstat(path);
  check(info.isFile() && info.nlink === 1, 'E7_REGULAR_FILE_REQUIRED');
  return readFile(path);
}

export async function verifyE7Package(directory, pin) {
  check(process.versions.node.split('.')[0] === '22' && typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin),
    'E7_NODE22_AND_EXTERNAL_PIN_REQUIRED');
  const root = resolve(directory);
  for (let dir = dirname(join(root, verifierPath)); ; dir = dirname(dir)) {
    const info = await lstat(dir);
    check(info.isDirectory() && !info.isSymbolicLink(), 'E7_DIRECTORY_REQUIRED');
    if (dir === dirname(dir)) break;
  }
  const bytes = await readRegular(join(root, manifestName));
  check(hash(bytes) === pin, 'E7_MANIFEST_PIN_MISMATCH');
  const manifest = JSON.parse(bytes);
  check(manifest.profileId === E7_PROFILE && manifest.version === E7_VERSION, 'E7_PACKAGE_PROFILE_REQUIRED');

  const verifier = manifest.files.find(file => file.path === verifierPath);
  check(verifier?.sha256 === hash(await readRegular(join(root, verifierPath))), 'E7_VERIFIER_CHANGED');
  // ESM caches the verifier as well as calculation modules by URL.
  const canonicalRoot = await realpath(root);
  const previous = importedCodePins.get(canonicalRoot);
  check(!previous || previous === pin, 'E7_CODE_VERSION_RELOCATION_REQUIRED');
  importedCodePins.set(canonicalRoot, pin);
  const { verifyEngineArtifact } = await load(root, verifierPath);
  await verifyEngineArtifact(root, pin);

  const { verifyE6Package } = await load(root, e6Entry);
  const inner = await verifyE6Package(join(root, 'e6'), manifest.e6ManifestSha256);
  check(inner.sourceRevision === manifest.sourceRevision &&
    inner.sourceState.workingTreeStatusSha256 === manifest.sourceState.workingTreeStatusSha256 &&
    inner.acceptedDataPackSha256 === manifest.acceptedDataPackSha256, 'E7_E6_MANIFEST_BINDING');
  return manifest;
}

function freezeTree(value, visited = new WeakSet()) {
  if (value !== null && typeof value === 'object' && !visited.has(value)) {
    visited.add(value);
    for (const child of Object.values(value)) freezeTree(child, visited);
    Object.freeze(value);
  }
  return value;
}

/**
 * Open a pinned, data-backed handle from a restored artifact. The host trusts this
 * bootstrap and keeps its code directory stable while the initial imports execute.
 */
export async function openEngineSdk(options) {
  const fields = ['manifestSha256', 'dataDirectory'];
  check(options && [Object.prototype, null].includes(Object.getPrototypeOf(options)) &&
    Reflect.ownKeys(options).length === fields.length && fields.every(key => {
      const field = Object.getOwnPropertyDescriptor(options, key);
      return field?.enumerable && typeof field.value === 'string' && field.value.length > 0;
    }), 'E7_SDK_OPTIONS_REQUIRED');
  const { manifestSha256, dataDirectory } = options;
  const root = import.meta.dirname;
  const manifest = await verifyE7Package(root, manifestSha256);
  const { loadEngineE6 } = await load(root, 'scripts/engine/e6.mjs');
  const { projectReadModel } = await load(root, 'scripts/engine/e7-read-model.mjs');
  let engine = await loadEngineE6({ dataDirectory: resolve(dataDirectory) });
  const data = engine.dataPackIdentity;
  check(data.manifestContentSha256 === manifest.acceptedDataPackSha256, 'E7_APPROVED_DATA_PACK_BINDING');
  const identity = Object.freeze({
    sdkProfileId: E7_PROFILE,
    sdkVersion: E7_VERSION,
    sourceRevision: manifest.sourceRevision,
    manifestSha256,
    dataPackSha256: data.manifestContentSha256,
    dataPackId: data.id,
    dataPackVersion: data.version,
  });
  return Object.freeze({
    identity,
    calculate(request, view = 'READ_MODEL') {
      if (!engine) throw new Error('E7_SDK_CLOSED');
      if (view !== 'READ_MODEL' && view !== 'AUDIT') throw new RangeError('E7_VIEW_REQUIRED');
      const audit = engine.calculate(request);
      return freezeTree(view === 'READ_MODEL' ? projectReadModel(audit, identity) : audit);
    },
    close() {
      engine = undefined;
    },
  });
}

function argumentsFor(action, pairs) {
  const accepted = { verify: [], restore: ['--out', '--data-pack', '--data-out'] };
  check(Object.hasOwn(accepted, action), 'E7_PACKAGE_ACTION');
  const allowed = ['--manifest-sha', ...accepted[action]];
  const result = Object.create(null);
  for (let i = 0; i < pairs.length; i += 2) {
    const key = pairs[i], value = pairs[i + 1];
    check(allowed.includes(key) && !Object.hasOwn(result, key) && value, 'E7_PACKAGE_ARGUMENTS');
    result[key] = value;
  }
  check(result['--manifest-sha'] && (action !== 'restore' || result['--out']), 'E7_PACKAGE_ARGUMENTS');
  return result;
}

export async function runE7Package(directory, [action, ...pairs]) {
  const root = resolve(directory);
  const options = argumentsFor(action, pairs), pin = options['--manifest-sha'];
  const manifest = await verifyE7Package(root, pin);
  if (action === 'verify') return { status: 'VERIFIED', files: manifest.files.length, sourceRevision: manifest.sourceRevision };

  const { createNewDirectory, pathsOverlap, validateNewDirectory, writeNew } =
    await load(root, 'e6/e5/e3/e2/e1/core/scripts/offline/integrity.mjs');
  const { runE6Package } = await load(root, e6Entry);
  const target = resolve(options['--out']), hasData = Object.hasOwn(options, '--data-pack');
  check(hasData === Object.hasOwn(options, '--data-out'), 'E7_PAIRED_DATA_PATHS');
  const paths = [root, target, ...(hasData ? [options['--data-pack'], options['--data-out']] : [])];
  for (const [index, path] of paths.entries()) {
    check(paths.slice(index + 1).every(other => !pathsOverlap(path, other)), 'E7_OVERLAPPING_PATHS');
  }
  if (hasData) await validateNewDirectory(options['--data-out'], { privateOnly: true });
  await createNewDirectory(target);

  const args = ['restore', '--manifest-sha', manifest.e6ManifestSha256, '--out', join(target, 'e6')];
  if (hasData) args.push('--data-pack', options['--data-pack'], '--data-out', options['--data-out']);
  await runE6Package(join(root, 'e6'), args);
  for (const { path } of manifest.files) {
    if (!path.startsWith('e6/')) await writeNew(target, path, await readRegular(join(root, path)));
  }
  await writeNew(target, manifestName, await readRegular(join(root, manifestName)));
  await verifyE7Package(target, pin);
  return { status: 'RESTORED', files: manifest.files.length, dataPackRestored: hasData };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.stdout.write(JSON.stringify(await runE7Package(import.meta.dirname, process.argv.slice(2))) + '\n');
  } catch (error) {
    const code = /^[A-Z][A-Z_0-9]{2,100}$/.test(error?.message) ? error.message : 'E7_PACKAGE_REJECTED';
    process.stderr.write(code + '\n');
    process.exitCode = 1;
  }
}
