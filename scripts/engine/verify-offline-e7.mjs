/** Restore pinned E7 code and its separately approved data, then exercise an outside SDK consumer. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { appendFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { writeOfflineGuards } from '../offline/guards.mjs';
import { createNewDirectory, digest, filesBelow, hashFiles, parsePairs, pathsOverlap } from '../offline/integrity.mjs';
import { verifyE7Package } from './e7-package.mjs';
import { E6_BIRTH_CASES } from '../../test/fixtures/e6-birth-cases-v1.mjs';

const execute = promisify(execFile);
const repo = resolve(import.meta.dirname, '../..');
const timeout = 300000;
const save = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

async function prepareGuards(dir) {
  const { loader, preload } = await writeOfflineGuards(dir, { forbiddenRoot: repo });
  const scope = join(dir, 'deny-checkout-reads.mjs'), writable = join(dir, 'restore-guard.mjs');
  await writeFile(scope, `
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncBuiltinESMExports } from 'node:module';
let denied = [];
export function forbidWarmReads(...roots) { denied = roots.map(root => resolve(root)); }
function inside(rootpath,path) {
  const local = relative(rootpath, path);
  return !isAbsolute(local) && local.split(/[\\\\/]/)[0] !== '..';
}
function check(path) {
  if (typeof path === 'number') return;
  if (path instanceof URL && path.protocol === 'file:') path = fileURLToPath(path);
  const target = resolve(String(path));
  if (inside(${JSON.stringify(repo)}, target)) throw Error('E7_DEVELOPER_FILE_READ_DENIED');
  if (denied.some(rootpath => inside(rootpath, target))) throw Error('E7_WARM_ARTIFACT_READ_DENIED');
}
for (const name of ['readFile','createReadStream','readdir','open','lstat','stat','realpath','access']) {
  for (const [obj,key] of [[fs,name],[fs,name+'Sync'],[fsp,name]]) {
    const original = obj[key];
    if (typeof original === 'function') obj[key] = function(path,...args) { check(path); return original.call(this,path,...args); };
  }
}
syncBuiltinESMExports();
`, { flag: 'wx' });
  await writeFile(writable, `
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { register, syncBuiltinESMExports } from 'node:module';
const deny = () => { throw Error('OFFLINE_NETWORK_DENIED'); };
globalThis.fetch = deny;
net.Socket.prototype.connect = deny;
net.Server.prototype.listen = deny;
http.request = deny;
http.get = deny;
https.request = deny;
https.get = deny;
process.env = new Proxy(process.env, { get(env,key) {
  if (typeof key === 'string' && /KASI|API_KEY|SERVICE_KEY/i.test(key)) throw Error('OFFLINE_KEY_ACCESS_DENIED');
  return Reflect.get(env,key);
} });
syncBuiltinESMExports();
register(${JSON.stringify(pathToFileURL(loader).href)});
`, { flag: 'wx' });
  return { scope, preload, writable };
}

function processSetup(tz, cwd, guards, restore) {
  const env = { PATH: '', TZ: tz };
  for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key];
  const flags = [guards.scope, restore ? guards.writable : guards.preload]
    .flatMap(path => ['--import', pathToFileURL(path).href]);
  return { flags, options: { env, cwd, windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 } };
}

/** Change only a detached copy, after a child has opened and calculated once. */
function mutateDuringSnapshot(flags, options, file, args, change) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...flags, file, ...args], options);
    const marker = 'SNAPSHOT_READY\n';
    let stdout = '', stderr = '', mutation = null;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (!mutation && stdout.startsWith(marker)) {
        mutation = change().then(() => child.stdin.end('proceed\n'));
        mutation.catch(error => { child.kill(); reject(error); });
      }
    });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.stdin.on('error', reject);
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code !== 0 || stderr || !mutation) return reject(Error('SNAPSHOT: ' + (code ?? signal) + ' ' + stderr));
      resolve(stdout.slice(marker.length));
    });
  });
}

export async function verifyDetachedE7({ artifact, pin, dataPack, out }) {
  assert.ok(![artifact, dataPack, repo].some(path => pathsOverlap(path, out)), 'fresh detached directory required');
  const manifest = await verifyE7Package(artifact, pin);
  assert.equal(manifest.buildMode, 'FIXED_SOURCE_REVISION');
  const fixturesPath = join(repo, 'test/fixtures');
  const expectedBytes = await readFile(join(fixturesPath, 'e7-e6-audit-sha-v1.json'));
  const expected = JSON.parse(expectedBytes);
  assert.equal(expected.dataPackSha256, manifest.acceptedDataPackSha256);
  assert.deepEqual(expected.rows.map(row => row.id), E6_BIRTH_CASES.map(row => row.id));
  const fixtureRows = expected.rows.map((row, index) => ({ ...row, request: E6_BIRTH_CASES[index].request }));
  for (const { fromCase, queryKind, ...row } of expected.additionalCases) {
    const { request } = fixtureRows.find(item => item.id === fromCase);
    fixtureRows.push({ ...row, request: { ...request, query: { ...request.query, kind: queryKind } } });
  }
  const dir = await createNewDirectory(out, { privateOnly: true });
  const delivery = join(dir, 'input-code'), dataDelivery = join(dir, 'input-data');
  const engine = join(dir, 'engine'), data = join(dir, 'server-data');
  const consumer = join(dir, 'consumer'), runner = join(consumer, 'sdk-verification.mjs');
  const requests = join(consumer, 'requests.json');
  const checkoutFile = join(repo, 'scripts/engine/e6.mjs');
  const processes = [];
  try {
    await cp(artifact, delivery, { recursive: true });
    await cp(dataPack, dataDelivery, { recursive: true });
    await mkdir(consumer);
    await cp(join(fixturesPath, 'e7-detached-sdk-runner-v1.mjs'), runner);
    await save(requests, fixtureRows);
    const guards = await prepareGuards(dir);
    async function run(label, file, args, { tz = 'UTC', restore = false, change } = {}) {
      const { flags, options } = processSetup(tz, consumer, guards, restore);
      const started = performance.now();
      try {
        const result = change ? { stdout: await mutateDuringSnapshot(flags, options, file, args, change), stderr: '' } :
          await execute(process.execPath, [...flags, file, ...args], options);
        assert.equal(result.stderr, '', label);
        processes.push({ label, tz, status: 'PASS', elapsedMs: Math.round(performance.now() - started),
          bytes: Buffer.byteLength(result.stdout), sha256: digest(result.stdout) });
        return result.stdout;
      } catch (error) {
        processes.push({ label, tz, status: 'FAIL', elapsedMs: Math.round(performance.now() - started) });
        throw error;
      }
    }
    const restoreArgs = ['restore', '--manifest-sha', pin, '--out', engine, '--data-pack', dataDelivery, '--data-out', data];
    await run('RESTORE_SPLIT_ARTIFACT', join(delivery, 'engine.mjs'), restoreArgs, { restore: true });
    const runArgs = (action, code = engine, dataDirectory = data) => [action, code, pin, dataDirectory, requests, checkoutFile];
    const utc = await run('ONE_HANDLE_BOTH_VIEWS', runner, runArgs('suite'));
    const seoul = await run('ONE_HANDLE_BOTH_VIEWS', runner, runArgs('suite'), { tz: 'Asia/Seoul' });
    assert.equal(seoul, utc, 'detached UTC and Seoul bytes');
    const suite = JSON.parse(utc);
    assert.equal(suite.rows.length, fixtureRows.length);
    await save(join(dir, 'example-read-model.json'), suite.examples.point.compact);
    await save(join(dir, 'example-audit.json'), suite.examples.point.audit);
    await save(join(dir, 'example-compare-read-model.json'), suite.examples.compare);

    const alteredData = join(dir, 'tamper-data');
    await cp(data, alteredData, { recursive: true });
    const snapshot = await run('WARM_SNAPSHOT_REOPEN_REJECTS_EDITED_DATA', runner, runArgs('snapshot', engine, alteredData), {
      change: () => appendFile(join(alteredData, 'NOTICE.txt'), '\n'),
    });
    const alteredCode = join(dir, 'tamper-code');
    await cp(engine, alteredCode, { recursive: true });
    await appendFile(join(alteredCode, 'scripts/engine/e7-read-model.mjs'), '\nthrow Error("unverified code executed");\n');
    await run('MODULE_CHANGED', runner, runArgs('reject-module', alteredCode));
    await appendFile(join(alteredCode, 'engine-manifest.json'), '\n');
    await run('MANIFEST_CHANGED', runner, runArgs('reject-manifest', alteredCode));
    assert.deepEqual(await hashFiles(data, await filesBelow(data)), await hashFiles(dataPack, await filesBelow(dataPack)));
    const receipt = {
      status: 'PASS', node: process.version, sourceRevision: manifest.sourceRevision, pin,
      dataPackSha256: manifest.acceptedDataPackSha256, dataMode: 'APPROVED_SERVER_PACK', restoredDataBytesEqual: true,
      e6Baseline: { sourceRevision: expected.sourceRevision, manifestSha256: expected.codeManifestSha256,
        fixtureSha256: digest(expectedBytes), exactAuditHashesMatched: fixtureRows.length,
        archivedCases: expected.rows.length, additionalCases: expected.additionalCases.length },
      environmentsByteEqual: true, suite: { ...suite, examples: undefined }, snapshot: JSON.parse(snapshot), processes,
    };
    await save(join(dir, 'receipt.json'), receipt);
    return receipt;
  } catch (error) {
    await save(join(dir, 'failure.json'), { pin, sourceRevision: manifest.sourceRevision, processes, error: error.message });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parsePairs(process.argv.slice(2), ['--artifact', '--manifest-sha', '--data-pack', '--out']);
  const result = await verifyDetachedE7({ artifact: options['--artifact'], pin: options['--manifest-sha'],
    dataPack: options['--data-pack'], out: options['--out'] });
  console.log(JSON.stringify({ status: result.status, processes: result.processes.length,
    exactAuditHashesMatched: result.e6Baseline.exactAuditHashesMatched, pin: result.pin }));
}
