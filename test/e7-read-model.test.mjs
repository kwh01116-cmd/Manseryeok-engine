import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { E7_READ_MODEL_SCHEMA, assertReadModelReferences, projectReadModel, resolveReadModelPointer }
  from '../scripts/engine/e7-read-model.mjs';

test('E7 reference reader respects valid escapes and rejects inherited or missing targets', () => {
  const output = { 'a/b': { '~value': [42, null] } };
  assert.equal(resolveReadModelPointer(output, '/a~1b/~0value/0'), 42);
  assert.equal(resolveReadModelPointer(output, '/a~1b/~0value/1'), null);
  assert.throws(() => resolveReadModelPointer(output, '/constructor'), /E7_DANGLING_READ_MODEL_POINTER/);
  assert.throws(() => resolveReadModelPointer(output, '/a~1b/~2value'), /E7_INVALID_READ_MODEL_POINTER/);
});

test('E7 rejects a legacy pointer and a valid pointer into a different natal candidate', () => {
  assert.throws(() => assertReadModelReferences({
    candidates: [], coverage: { birth: { resultRef: '/e5/e3/e2/existing/calculation' } },
  }), /E7_DANGLING_READ_MODEL_POINTER/);
  assert.throws(() => assertReadModelReferences({
    candidates: [{ natalFactRefs: ['/candidates/1/pillars/0'] }, { pillars: [{ stem: '甲', branch: '子' }] }],
  }), /E7_CROSS_CANDIDATE_REFERENCE/);
});

test('E7 refuses to project a serialized or externally constructed audit result', () => {
  assert.throws(() => projectReadModel({
    schemaVersion: 'manseryeok-engine-e6-result-v1', e5: { e3: { e2: {} } }, candidates: [],
  }, {}), /ISSUED_E6_RESULT_REQUIRED/);
});

test('E7 schema fixes the compact envelope, tables, and typed diff links', async () => {
  const file = new URL('../docs/contracts/engine-e7-read-model-v1.schema.json', import.meta.url);
  const schema = JSON.parse(await readFile(file, 'utf8'));
  const { candidate, layer, diff, identity } = schema.$defs;
  assert.equal(schema.properties.schemaVersion.const, E7_READ_MODEL_SCHEMA);
  assert.equal(schema.additionalProperties, false);
  assert.equal(Object.hasOwn(schema.properties, 'e5'), false);
  assert.ok(['periods', 'positions', 'pairs', 'triads', 'timeContexts'].every(key => candidate.required.includes(key)));
  assert.ok(['manifestSha256', 'dataPackSha256', 'dataPackVersion'].every(key => identity.required.includes(key)));
  assert.ok(['status', 'missingData', 'periodRef'].every(key => layer.required.includes(key)));
  assert.ok(['addedRefs', 'endedRefs', 'maintainedRefs', 'uncomparable'].every(key => diff.required.includes(key)));
});
