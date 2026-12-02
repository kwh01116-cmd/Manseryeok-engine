/** Local build/restore benchmark. The measured client uses only Node builtins. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { availableParallelism, cpus, platform, arch } from 'node:os';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { performance } from 'node:perf_hooks';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ids = ['SAME_TIME_MIDNIGHT_BIRTH', 'MONTH_DIFF', 'MAX_RANGE_COMPLETE'];
const repetitions = 20;
const importEntry = root => import(pathToFileURL(join(root, 'engine.mjs')).href);
const med = values => {
  const sorted = [...values].sort((a, b) => a - b), i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};
const stats = values => ({
  median: med(values),
  p95: [...values].sort((a, b) => a - b)[Math.ceil(.95 * values.length) - 1],
});
const inside = (root, path) => {
  const name = relative(root, path);
  return name && !name.startsWith('..') && !/^[A-Z]:/i.test(name);
};

function installStageRecorder({ code, data }) {
  const originalRead = fs.readFile, files = new Map(), spans = [];
  fs.readFile = async function readFile(path, ...args) {
    const start = performance.now();
    const value = await originalRead(path, ...args);
    if (typeof path !== 'string' || !(inside(data, path) || inside(code, path))) return value;
    const tree = inside(data, path) ? 'pack' : 'code';
    const key = tree + '/' + relative(tree === 'pack' ? data : code, path).replaceAll('\\', '/');
    const entry = files.get(key) ?? { count: 0, ms: 0, bytes: 0 };
    entry.count++;
    entry.ms += performance.now() - start;
    entry.bytes += Buffer.byteLength(value);
    files.set(key, entry);
    return value;
  };
  syncBuiltinESMExports();
  globalThis.__e7Benchmark = {
    start: () => performance.now(),
    end: (name, start) => spans.push({ name, ms: performance.now() - start }),
  };
  const mark = (name, line) =>
    '{const _t=globalThis.__e7Benchmark.start();try{' + line +
      '}finally{globalThis.__e7Benchmark.end(' + JSON.stringify(name) + ',_t);}}';
  const timedValue = (source, marker, name) => {
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, name);
    const from = start + marker.length;
    const to = source.indexOf(';', from);
    return source.slice(0, from) + '(() => ' + mark(name, 'return ' + source.slice(from, to) + ';') +
      ')()' + source.slice(to);
  };
  const wrapFunction = (source, name, stage) => {
    const signature = new RegExp('^export (?:async )?function ' + name + '\\([^\n]*\\) \\{$', 'm').exec(source);
    if (!signature) return source;
    const from = signature.index + signature[0].length;
    const to = source.indexOf('\n}', from);
    assert.ok(to > from, name);
    return source.slice(0, from) + mark(stage, source.slice(from, to)) + source.slice(to);
  };
  const hook = registerHooks({
    load(url, context, next) {
      const result = next(url, context);
      if (!url.startsWith('file:') || result.format !== 'module') return result;
      const path = fileURLToPath(url);
      if (!inside(code, path)) return result;
      let source = Buffer.from(result.source).toString('utf8');
      if (path.endsWith(join('scripts', 'engine', 'e6.mjs')) && source.includes('const temporal = time.query')) {
        source = timedValue(source, 'const e5 = ', 'natalAndE5');
        source = timedValue(source, 'const temporal = ', 'e6Time');
        source = source.replace('return project(e5, temporal, request);',
          'const result = project(e5, temporal, request); return result;');
        source = timedValue(source, 'const result = ', 'e6RelationsAndAudit');
      } else if (path.endsWith(join('scripts', 'engine', 'e6-context.mjs'))) {
        source = timedValue(source, 'const profile = ', 'e6ClockProfile');
        const start = source.indexOf('    const { events } = getLocalChartEventContext(profile);');
        const end = source.indexOf('    return calendar;', start) + '    return calendar;'.length;
        if (start !== -1) source = source.slice(0, start) + mark('e6CalendarIndex', source.slice(start, end)) + source.slice(end);
      } else if (path.endsWith(join('scripts', 'server', 'engine.mjs')) && source.includes('function prepare(')) {
        const start = source.indexOf('  const chart=createLocalChartProfile(');
        const end = source.indexOf('return value;', start) + 'return value;'.length;
        assert.ok(start >= 0 && end > start);
        source = source.slice(0, start) + mark('natalProfileIndex', source.slice(start, end)) + source.slice(end);
      } else if (path === join(code, 'engine.mjs')) {
        source = wrapFunction(source, 'verifyE6Package', 'codeVerification');
        source = wrapFunction(source, 'verifyE7Package', 'codeVerification');
      } else if (path.endsWith(join('scripts', 'server-data', 'load.mjs'))) {
        const token = 'export async function loadServerApiOnlyDataPack(options){';
        const start = source.indexOf(token) + token.length;
        if (source.includes(token)) {
          const end = source.indexOf('\n}', start);
          source = source.slice(0, start) + mark('packLoad', source.slice(start, end)) + source.slice(end);
        }
      } else if (path.endsWith(join('scripts', 'engine', 'e7-read-model.mjs'))) {
        source = wrapFunction(source, 'projectReadModel', 'readModelProjection');
      }
      return { ...result, source };
    },
  });
  return { read: () => [...files], drain: () => spans.splice(0), deregister: () => hook.deregister() };
}

async function child([revision, codePath, pin, dataPath, requests, mode, coldId]) {
  const code = resolve(codePath), data = resolve(dataPath), samples = new Map();
  for (const id of ids) samples.set(id, JSON.parse(await fs.readFile(join(requests, id + '.json'), 'utf8')));
  const start = performance.now();
  const recorder = mode === 'stages' ? installStageRecorder({ code, data }) : null;
  const entry = await importEntry(code);
  let sdk;
  if (revision === 'e6') {
    await entry.verifyE6Package(code, pin);
    const { loadEngineE6 } = await import(pathToFileURL(join(code, 'scripts/engine/e6.mjs')).href);
    sdk = await loadEngineE6({ dataDirectory: data });
  } else {
    sdk = await entry.openEngineSdk({ manifestSha256: pin, dataDirectory: data });
  }
  const initializationMs = performance.now() - start;
  const startupStages = recorder?.drain() ?? [];
  const measure = (id, view) => {
    const start = performance.now();
    const result = sdk.calculate(samples.get(id), view);
    const calculated = performance.now();
    const json = JSON.stringify(result);
    return { id, view, calculateMs: calculated - start, jsonMs: performance.now() - calculated,
      bytes: Buffer.byteLength(json), stages: recorder?.drain() ?? [] };
  };
  const mainView = revision === 'e6' ? 'AUDIT' : 'READ_MODEL';
  const first = measure(coldId, mainView);
  const coldMs = performance.now() - start;
  const processElapsedThroughFirstMs = process.uptime() * 1000;
  if (recorder) {
    const startup = startupStages.map(stage => stage.name), firstCall = first.stages.map(stage => stage.name);
    assert.deepEqual(startup.filter(stage => stage === 'packLoad').length, revision === 'e6' ? 2 : 1);
    assert.ok(startup.includes('codeVerification'));
    for (const stage of ['natalAndE5', 'e6Time', 'e6RelationsAndAudit', 'natalProfileIndex', 'e6CalendarIndex']) {
      assert.ok(firstCall.includes(stage), stage);
    }
    if (revision === 'e7') assert.ok(firstCall.includes('readModelProjection'));
  }
  const rows = [];
  const collect = () => { global.gc?.(); return process.memoryUsage(); };
  const before = collect(), memory = [];
  if (mode === 'warm' || mode === 'stages') {
    const count = mode === 'stages' ? 2 : repetitions;
    for (let i = 0; i < count; i++) {
      const order = [...ids.slice(i % ids.length), ...ids.slice(0, i % ids.length)];
      for (const id of order) {
        const views = revision === 'e6' ? ['AUDIT'] : i % 2 ? ['AUDIT', 'READ_MODEL'] : ['READ_MODEL', 'AUDIT'];
        for (const view of views) rows.push(measure(id, view));
      }
      memory.push(process.memoryUsage());
    }
  }
  const after = collect();
  sdk.close?.();
  recorder?.deregister();
  return { revision, pin, mode, initializationMs, startupStages, coldMs, processElapsedThroughFirstMs, first, rows,
    memory: { before, samples: memory, after }, files: recorder?.read() ?? [] };
}

async function main([e6, pin6, e7, pin7, data, requests, out]) {
  assert.equal(process.versions.node.split('.')[0], '22');
  assert.ok(out && process.argv.length === 9, 'Expected E6-dir E6-pin E7-dir E7-pin data-dir requests-dir new-output-file');
  const runs = [];
  for (const [revision, code, pin] of [['e6', e6, pin6], ['e7', e7, pin7]]) {
    for (const [i, id] of ids.entries()) {
      for (const mode of i === 0 ? ['warm', 'stages'] : ['cold']) {
        process.stderr.write(JSON.stringify({ event: 'benchmark-start', revision, id, mode }) + '\n');
        const bytes = execFileSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--child',
          revision, code, pin, data, requests, mode, id], { maxBuffer: 4 * 1024 * 1024 });
        const run = JSON.parse(bytes);
        runs.push(run);
        process.stderr.write(JSON.stringify({ event: 'benchmark-end', revision, id, mode, coldMs: run.coldMs }) + '\n');
      }
    }
  }
  const summary = runs.filter(run => run.mode === 'warm').flatMap(run => ids.flatMap(id =>
    (run.revision === 'e6' ? ['AUDIT'] : ['AUDIT', 'READ_MODEL']).map(view => {
      const rows = run.rows.filter(row => row.id === id && row.view === view);
      const cold = runs.find(other => other.revision === run.revision && other.mode !== 'stages' && other.first.id === id);
      return { revision: run.revision, id, view, count: rows.length, bytes: rows[0].bytes,
        calculateMs: stats(rows.map(row => row.calculateMs)), jsonMs: stats(rows.map(row => row.jsonMs)),
        initializationMs: cold.initializationMs,
        coldMs: view === cold.first.view ? cold.coldMs : null };
    })));
  await fs.writeFile(out, JSON.stringify({
    node: process.version, host: { platform: platform(), arch: arch(), cpu: cpus()[0].model, logicalCPUs: availableParallelism() },
    warmRepetitions: repetitions, summary, runs,
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(summary, null, 2));
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === '--child') console.log(JSON.stringify(await child(rest)));
else await main([mode, ...rest]);
