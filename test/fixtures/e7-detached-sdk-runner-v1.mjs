/** Detached test consumer. The verifier copies this script beside restored code and data. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { forbidWarmReads } from '../deny-checkout-reads.mjs';

const json = value => JSON.stringify(value);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const load = async file => JSON.parse(await readFile(file, 'utf8'));
const [mode, codeDirectory, manifestSha256, dataDirectory, requestFile, checkoutFile] = process.argv.slice(2);
const { openEngineSdk } = await import(pathToFileURL(join(codeDirectory, 'engine.mjs')).href);
const options = { manifestSha256, dataDirectory };
const open = () => openEngineSdk(options);

function acceptMutation(apply) {
  try { apply(); } catch (error) { if (!(error instanceof TypeError)) throw error; }
}

function assertSandbox() {
  assert.equal(process.versions.node.split('.')[0], '22');
  assert.equal(process.env.PATH, '');
  assert.throws(() => fetch('https://example.invalid'), /OFFLINE_NETWORK_DENIED/);
  assert.throws(() => process.env.KASI_SERVICE_KEY, /OFFLINE_KEY_ACCESS_DENIED/);
  assert.throws(() => readFile(checkoutFile), /E7_DEVELOPER_FILE_READ_DENIED/);
  return Promise.all([
    assert.rejects(import('node:child_process'), /OFFLINE_NETWORK_OR_PROCESS_IMPORT_DENIED/),
    assert.rejects(import(pathToFileURL(checkoutFile).href), /OFFLINE_DEVELOPER_PATH_DENIED/),
  ]);
}

// Deliberately read the compact contract without using its production pointer resolver.
function follow(root, ref) {
  if (ref === null) return null;
  assert.match(ref, /^\/candidates\//);
  return ref.split('/').slice(1).reduce((value, token) => value[token.replaceAll('~1', '/').replaceAll('~0', '~')], root);
}

const pick = (value, names) => Object.fromEntries(names.map(name => [name, value[name]]));
const periodFields = ['stem', 'branch', 'periodRef', 'fromInclusive', 'toExclusive', 'nominalConvention', 'ordinal', 'yearLabel'];
const pairFields = ['key', 'shapeKey', 'kind', 'category', 'orientation', 'symbols', 'ruleId', 'sourceRefs', 'effectStatus'];

function compareSummary(compact, projected, prior, id) {
  for (const mode of ['common', 'possible']) {
    assert.deepEqual(projected.pairRefs[mode].map(ref => follow(compact, ref).key), prior.pairKeys[mode], id);
    assert.deepEqual(projected.triadGroupRefs[mode].map(ref => {
      const { key, state } = follow(compact, ref);
      return key + ':' + state;
    }), prior.triadObservations[mode], id);
  }
  assert.deepEqual(projected.uninspectedLayers, prior.uninspectedLayers, id);
}

function checkContexts(compact, row, candidate, parent) {
  for (const [index, context] of candidate.timeContexts.entries()) {
    const old = parent.timeContexts[index];
    const timeFields = ['natalCandidateRef', 'timeContextRef', 'asOf', 'assumptions', 'unavailableLayers', 'limitationCodes'];
    assert.deepEqual(pick(context, timeFields), pick(old, timeFields), row.id);
    for (const [layer, actual] of Object.entries(context.layers)) {
      const prior = old.layers[layer];
      const layerFields = ['status', 'policyId', 'policyVersion', 'sourceRefs', 'missingData', 'limitationCodes'];
      assert.deepEqual(pick(actual, layerFields), pick(prior, layerFields), row.id + ' ' + layer);
      const period = follow(compact, actual.periodRef);
      if (!prior.period) assert.equal(period, null, row.id);
      else assert.deepEqual(pick(period, periodFields), pick(prior.period, periodFields), row.id);
    }
    const compactPairs = context.observations.pairRefs.map(ref => follow(compact, ref));
    assert.deepEqual(compactPairs.map(pair => pick(pair, pairFields)), old.observations.pairs.map(pair => pick(pair, pairFields)), row.id);
    assert.deepEqual(compactPairs.map(pair => pair.positionRefs.map(ref => follow(compact, ref).positionRef)),
      old.observations.pairs.map(pair => pair.positions.map(pos => pos.positionRef)), row.id);
    assert.deepEqual(context.observations.triadRefs.map(ref => {
      const triad = follow(compact, ref);
      return [triad.key, triad.state, triad.members.map(member => member.positionRefs.map(pos => follow(compact, pos).positionRef))];
    }), old.observations.triads.map(triad => [triad.key, triad.state,
      triad.members.map(member => member.positions.map(pos => pos.positionRef))]), row.id);
  }
  const ids = refs => refs.map(ref => follow(compact, ref).timeContextRef);
  const actual = candidate.observationSummary, prior = parent.observationSummary;
  assert.equal(candidate.selection.kind, parent.selection.kind, row.id);
  if (candidate.selection.kind === 'COMPARE') {
    for (const field of ['leftTimeContextRefs', 'rightTimeContextRefs']) {
      assert.deepEqual(ids(candidate.selection[field]), parent.selection[field], row.id);
    }
    compareSummary(compact, actual.from, prior.from, row.id);
    compareSummary(compact, actual.to, prior.to, row.id);
  } else if (candidate.selection.kind === 'RANGE') {
    assert.equal(candidate.selection.segments.length, parent.selection.segments.length, row.id);
    for (const [index, segment] of candidate.selection.segments.entries()) {
      const expected = parent.selection.segments[index], bounds = ['fromInclusive', 'toExclusive'];
      assert.deepEqual(pick(segment, bounds), pick(expected, bounds), row.id);
      assert.deepEqual(ids(segment.timeContextRefs), expected.timeContextRefs, row.id);
      compareSummary(compact, actual[index], prior[index], row.id);
    }
  } else {
    assert.deepEqual(ids(candidate.selection.timeContextRefs), parent.selection.timeContextRefs, row.id);
    compareSummary(compact, actual, prior, row.id);
  }
  if (!parent.comparison) assert.equal(candidate.comparison, null);
  else {
    assert.equal(candidate.comparison.status, parent.comparison.status, row.id);
    assert.equal(candidate.comparison.alternatives.length, parent.comparison.alternatives.length, row.id);
    for (const [i, alternative] of candidate.comparison.alternatives.entries()) {
      const old = parent.comparison.alternatives[i];
      for (const field of ['added', 'ended', 'maintained']) {
        assert.deepEqual(alternative[field + 'Refs'].map(ref => follow(compact, ref).key),
          old[field].map(pair => pair.key), row.id + ' ' + field);
      }
      assert.deepEqual(alternative.uncomparable.map(({ pairRef, side, missingLayers }) => [follow(compact, pairRef).key, side, missingLayers]),
        old.uncomparable.map(({ row: pair, side, missingLayers }) => [pair.key, side, missingLayers]), row.id);
    }
  }
}

function checkPurposes(audit, compact, row, candidate, parent, index) {
  const before = audit.e5.candidates[index].features.purposeComparison.result;
  const after = candidate.analysis.purposeComparison.result;
  const purposeFields = ['purpose', 'policyId', 'policyVersion', 'status', 'unresolvedConditions', 'sourceRefs'];
  const originalReferences = relation => Object.fromEntries(Object.entries(relation).map(([name, value]) => {
    if (['patternAssessmentRef', 'patternMemberRef'].includes(name) && typeof value === 'string' && value.startsWith('/')) {
      return [name, follow(compact, value).id];
    }
    if (Array.isArray(value)) {
      return [name, value.map(item => item && typeof item === 'object' ? originalReferences(item) : item)];
    }
    return [name, value];
  }));
  assert.deepEqual(after.relations.map(originalReferences), before.relations, row.id);
  assert.deepEqual(after.finalUsefulGod, before.finalUsefulGod, row.id);
  for (const [purpose, old] of Object.entries(before.assessments)) {
    const linked = follow(compact, candidate.purposeStatuses[purpose].resultRef);
    assert.equal(linked, after.assessments[purpose], row.id);
    assert.deepEqual(pick(linked, purposeFields), pick(old, purposeFields), row.id);
    assert.equal(candidate.purposeStatuses[purpose].status, parent.purposeStatuses[purpose].status, row.id);
    assert.deepEqual(linked.candidates.map(item => pick(item, ['family', 'element', 'stem', 'from', 'to', 'reasonCode', 'scope'])),
      old.candidates.map(item => pick(item, ['family', 'element', 'stem', 'from', 'to', 'reasonCode', 'scope'])), row.id);
  }
}

function checkResult(audit, compact, row, assertReferences) {
  assert.equal(hash(json(audit)), row.sha256, row.id + ' E6 audit digest');
  assert.equal(compact.schemaVersion, 'manseryeok-engine-e7-read-model-v1', row.id);
  assert.equal(compact.status, row.status, row.id);
  assert.equal(compact.relationshipRows, row.relationshipRows, row.id);
  assert.deepEqual(compact.limitationCodes, audit.limitationCodes, row.id);
  assert.deepEqual(compact.query, audit.query, row.id);
  assert.equal(compact.candidates.length, audit.candidates.length, row.id);
  if (!audit.candidates.length) assert.ok(compact.hold?.reasonCode, row.id);
  for (const [index, candidate] of compact.candidates.entries()) {
    const parent = audit.candidates[index];
    const pillar = ({ stem, branch }) => stem + branch;
    assert.equal(candidate.natalCandidateRef, parent.natalCandidateRef, row.id);
    assert.deepEqual(candidate.pillars.map(pillar), parent.pillars.map(pillar), row.id);
    assert.equal(candidate.timeContexts.length, parent.timeContexts.length, row.id);
    checkContexts(compact, row, candidate, parent);
    checkPurposes(audit, compact, row, candidate, parent, index);
  }
  if (row.diff) {
    const [diff] = compact.candidates[0].comparison.alternatives;
    assert.equal(diff.endedRefs.length, row.diff.ended, row.id);
    assert.equal(diff.uncomparable.length, row.diff.uncomparable, row.id);
  }
  assertReferences(compact);
}

async function runSuite() {
  await assertSandbox();
  const fixtures = await load(requestFile);
  await assert.rejects(openEngineSdk({ ...options, manifestSha256: '0'.repeat(64) }), /MANIFEST_PIN_MISMATCH/);
  const sdk = await open();
  assert.equal(sdk.identity.manifestSha256, manifestSha256);
  assert.match(sdk.identity.dataPackSha256, /^[a-f0-9]{64}$/);
  const { assertReadModelReferences, projectReadModel } = await import(
    pathToFileURL(join(codeDirectory, 'scripts/engine/e7-read-model.mjs')).href);
  const rows = [], examples = {};
  forbidWarmReads(codeDirectory, dataDirectory);
  assert.throws(() => readFile(join(dataDirectory, 'manifest.json')), /E7_WARM_ARTIFACT_READ_DENIED/);
  try {
    for (const { request, ...row } of fixtures) {
      const audit = sdk.calculate(request, 'AUDIT');
      const compact = sdk.calculate(request);
      checkResult(audit, compact, row, assertReadModelReferences);
      assert.deepEqual(compact.identity, sdk.identity, row.id);
      assert.equal(Object.hasOwn(compact, 'e5'), false, row.id);
      const auditJson = json(audit), compactJson = json(compact);
      for (const path of [codeDirectory, dataDirectory]) {
        assert.ok(!compactJson.includes(json(path).slice(1, -1)), row.id + ' local path');
      }
      if (audit.candidates.length) {
        assert.ok(Buffer.byteLength(compactJson) < Buffer.byteLength(auditJson), row.id + ' compact size');
      }
      rows.push({ id: row.id, status: compact.status, candidates: compact.candidates.length,
        relationshipRows: compact.relationshipRows, auditSha256: hash(auditJson), compactSha256: hash(compactJson),
        auditBytes: Buffer.byteLength(auditJson), compactBytes: Buffer.byteLength(compactJson) });
      if (row.id === 'SAME_TIME_MIDNIGHT_BIRTH') examples.point = { audit, compact };
      if (row.id === 'MONTH_DIFF') examples.compare = compact;
      if (row.id === 'TWO_NATAL_PARENTS') {
        const mixed = structuredClone(compact);
        mixed.candidates[0].pairs[0].positionRefs[0] = '/candidates/1/positions/0';
        assert.throws(() => assertReadModelReferences(mixed), /E7_CROSS_CANDIDATE_REFERENCE/);
      }
    }
    const [first, second] = fixtures;
    assert.throws(() => projectReadModel(structuredClone(examples.point.audit), sdk.identity), /ISSUED_E6_RESULT_REQUIRED/);
    const expectedAudit = rows[0].auditSha256, expectedCompact = rows[0].compactSha256;
    assert.notEqual(hash(json(sdk.calculate(second.request))), expectedCompact);
    const mutatedCompact = sdk.calculate(first.request), mutatedAudit = sdk.calculate(first.request, 'AUDIT');
    acceptMutation(() => { mutatedCompact.candidates[0].pillars[0].stem = 'CORRUPT'; });
    acceptMutation(() => { mutatedAudit.candidates[0].pillars.splice(0, 1); });
    acceptMutation(() => { sdk.identity.dataPackSha256 = 'CORRUPT'; });
    assert.throws(() => sdk.calculate(first.request, 'BAD_VIEW'), /E7_VIEW_REQUIRED/);
    assert.throws(() => sdk.calculate({ ...first.request, natalCandidateRef: 'OTHER' }), /E6_REQUEST_SCHEMA/);
    assert.throws(() => sdk.calculate({ ...first.request, query: { ...first.request.query, timeContextRef: 'OTHER' } }), /E6_QUERY_FIELDS/);
    assert.throws(() => sdk.calculate({
      ...first.request, selection: { ...first.request.selection, relationPolicyId: 'OTHER' },
    }), /E6_EXPLICIT_POLICY_REQUIRED/);
    assert.equal(hash(json(sdk.calculate(first.request))), expectedCompact);
    assert.equal(hash(json(sdk.calculate(first.request, 'AUDIT'))), expectedAudit);
    forbidWarmReads();
    const secondHandle = await open();
    try {
      assert.deepEqual(secondHandle.identity, sdk.identity);
      assert.equal(hash(json(secondHandle.calculate(first.request))), expectedCompact);
      sdk.close();
      assert.throws(() => sdk.calculate(first.request), /E7_SDK_CLOSED/);
      assert.doesNotThrow(() => sdk.close());
      assert.equal(hash(json(secondHandle.calculate(first.request))), expectedCompact);
    } finally {
      secondHandle.close();
    }
  } finally {
    sdk.close();
  }
  process.stdout.write(json({ rows, examples, lifecycle: 'PASS', requestIsolation: 'PASS',
    guards: 'PASS', noWarmArtifactReads: 'PASS' }));
}

async function runSnapshot() {
  const fixtures = await load(requestFile);
  const a = fixtures.find(row => row.id === 'MONTH_DIFF');
  const b = fixtures.find(row => row.id === 'MAX_RANGE_COMPLETE');
  const sdk = await open();
  try {
    const old = hash(json(sdk.calculate(a.request)));
    process.stdout.write('SNAPSHOT_READY\n');
    await new Promise(resolve => process.stdin.once('data', resolve));
    process.stdin.pause();
    assert.equal(hash(json(sdk.calculate(a.request))), old);
    assert.equal(hash(json(sdk.calculate(b.request, 'AUDIT'))), b.sha256);
    await assert.rejects(open(), /API_ONLY_FILE_CHANGED/);
  } finally {
    sdk.close();
  }
  process.stdout.write(json({ liveSnapshot: 'PASS', newHandleRejectsEditedData: 'PASS' }));
}

if (mode === 'suite') await runSuite();
else if (mode === 'snapshot') await runSnapshot();
else if (mode === 'reject-module') await assert.rejects(open(), /(?:E7|E1)_.*(?:CHANGED|MISMATCH)/);
else if (mode === 'reject-manifest') await assert.rejects(open(), /E7_MANIFEST_PIN_MISMATCH/);
else assert.fail('UNKNOWN E7 DETACHED TEST MODE');
