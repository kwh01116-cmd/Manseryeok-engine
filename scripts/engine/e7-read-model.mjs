import { assertIssuedE6Result } from './e6.mjs';

export const E7_READ_MODEL_SCHEMA = 'manseryeok-engine-e7-read-model-v1';

const analysisLayers = ['DAEUN', 'SEYUN', 'MONTHLY'];
const readModelFeatureNames = [
  'hiddenStems', 'twelveStages', 'relations', 'gongmang', 'sinsal', 'strength', 'eokbu', 'climate', 'pattern',
];
const temporalIdFields = new Set(['candidateRef', 'natalCandidateRef', 'parentCandidateRef', 'boundaryRef', 'periodRef',
  'timeContextRef', 'judgmentContextId']);
const observationLinkFields = new Set(['chain', 'controlledBy', 'controlTargets', 'exactRoots', 'sameElementOtherRoots',
  'opposingEvidence', 'sourceFactId']);

function check(condition, code, detail = '') {
  if (!condition) throw new RangeError(code + (detail ? ': ' + detail : ''));
}

export function resolveReadModelPointer(result, pointer) {
  check(typeof pointer === 'string' && pointer.startsWith('/'), 'E7_INVALID_READ_MODEL_POINTER');
  let target = result;
  for (const segment of pointer.slice(1).split('/')) {
    check(!/~(?![01])/.test(segment), 'E7_INVALID_READ_MODEL_POINTER', pointer);
    const property = segment.replaceAll('~1', '/').replaceAll('~0', '~');
    check(target !== null && typeof target === 'object' && Object.hasOwn(target, property),
      'E7_DANGLING_READ_MODEL_POINTER', pointer);
    target = target[property];
  }
  return target;
}

const fields = (value, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
const unique = values => [...new Set(values)];
const escape = value => value.replaceAll('~', '~0').replaceAll('/', '~1');

function table(prefix, rows) {
  const byId = new Map();
  return {
    add(id, item) {
      if (!byId.has(id)) {
        byId.set(id, prefix + '/' + rows.length);
        rows.push(item);
      }
      return byId.get(id);
    },
    get(id) {
      check(byId.has(id), 'E7_MISSING_TABLE_REFERENCE', id);
      return byId.get(id);
    },
  };
}

function natalPattern(value) {
  if (!value) return value;
  return {
    ...fields(value, ['candidateRef', 'candidateIndex', 'dayMaster', 'selection', 'effects', 'exclusions']),
    patterns: value.patterns.map(pattern => ({
      ...fields(pattern, ['patternType', 'patternNameKo', 'assessment', 'effectStatus']),
      competition: fields(pattern.competition, ['selectionEffect']),
    })),
  };
}

function compactEvidence(value) {
  if (value && typeof value === 'object' && typeof value.id === 'string' && value.id.includes('#m4-inner-') && value.links) {
    return {
      ...fields(value, ['id', 'kind', 'description', 'reviewRole', 'status', 'effectStatus', 'inputFactRefs',
        'inputEvidenceRefs', 'ruleRefs', 'policyRefs', 'sourceRefs', 'calculationSourceRefs']),
      links: value.links.map(link => ({ fromRef: link.from.locationId, toRef: link.to.locationId,
        ...fields(link, ['relation', 'relationBasis', 'effectStatus']) })),
    };
  }
  return value;
}

function birthResult(existing, emittedCandidateCount) {
  const calculation = existing.calculation;
  const result = calculation ? fields(calculation, ['status', 'reason', 'clock', 'input', 'policies', 'evidence', 'limits']) : null;
  const observation = ({ valuePath, ...value }) => {
    if (!valuePath) return value;
    const climate = /^m5\.candidates\[(\d+)\]$/.exec(valuePath);
    const index = climate ? Number(climate[1]) : null;
    const factRef = index !== null && index < emittedCandidateCount ? '/candidates/' + index + '/analysis/climate/result'
      : valuePath.includes('m1.chart') ? '/birth/calculation/chart' : null;
    return { ...value, factRef };
  };
  return {
    status: existing.status,
    calculation: result && {
      ...result,
      ...(calculation.chart && { chart: fields(calculation.chart, ['recordedBirthKstMinute', 'effectiveDayDate',
        'policies', 'confidence', 'confidenceScope', 'boundary', 'boundaryStatus', 'clockResolution']) }),
    },
    holds: existing.holds.map(observation),
    conditionals: (existing.conditionals ?? []).map(observation),
    limitations: existing.limitations,
    timeResolution: existing.timeResolution ?? null,
  };
}

function buildNatal(audit, index) {
  const parent = audit.candidates[index];
  const { e3 } = audit.e5;
  const { e2 } = e3;
  const prefix = '/candidates/' + index;
  const data = e2.existing.analysisData;
  const upstream = data?.base?.existing ?? data;
  const prior = e2.candidates[index];
  const orig = [prior, e3.candidates[index], audit.e5.candidates[index]];
  check(orig.every(item => item.candidateRef === parent.natalCandidateRef), 'E7_FOREIGN_NATAL_PARENT');

  const chart = prior.features.chart.result;
  const pattern = natalPattern(prior.features.pattern.result);
  const natal = {
    natalCandidateRef: parent.natalCandidateRef,
    pillars: parent.pillars.map(pillar => fields(pillar, ['role', 'stem', 'branch'])),
    seasonal: parent.seasonal,
    classifications: parent.classifications,
    chartContext: fields(chart, ['boundaryContext', 'clock']),
    analysis: {},
    evidence: [],
    positions: [],
    periods: [],
    pairs: [],
    triads: [],
    triadGroups: [],
    timeContexts: [],
  };
  const pointerAliases = new Map([
    ['/e5/e3/e2/existing/calculation', '/birth/calculation'],
    ['/e5/e3/e2/existing/status', '/birth/status'],
    ['/e5/e3/e2/existing/holds', '/birth/holds'],
    ['/e5/e3/e2/candidates/' + index + '/features/chart/result/pillars', prefix + '/pillars'],
    ['/e5/e3/e2/candidates/' + index + '/features/elementsTenGods/result', prefix + '/classifications'],
    ['/e5/e3/e2/existing/analysisData/base/innerPatterns/candidates/' + index, prefix + '/analysis/pattern/result'],
    ['/e5/e3/e2/existing/analysisData/base/existing/seasonal/candidates/' + index, prefix + '/seasonal'],
    ['/e5/e3/e2/existing/analysisData/m5/candidates/' + index, prefix + '/analysis/climate/result'],
    ['/e5/e3/e2/existing/analysisData/gongmang/' + index, prefix + '/analysis/gongmang/result'],
  ]);
  for (const [i, pillar] of natal.pillars.entries()) {
    pointerAliases.set('/e5/e3/e2/candidates/' + index + '/features/chart/result/pillars/' + i, prefix + '/pillars/' + i);
    pointerAliases.set('preview.candidates[' + index + '].' + pillar.role, prefix + '/pillars/' + i);
    pointerAliases.set(parent.natalCandidateRef + '.' + pillar.role, prefix + '/pillars/' + i);
    pointerAliases.set(parent.natalCandidateRef + '.' + pillar.role + '.stem', prefix + '/pillars/' + i + '/stem');
  }
  const allFeatures = [
    readModelFeatureNames.map(name => [name, prior.features[name]]),
    Object.entries(orig[1].features),
    Object.entries(orig[2].features),
  ];
  for (const [scope, entries] of allFeatures.entries()) for (const [name] of entries) {
    pointerAliases.set(['/e5/e3/e2', '/e5/e3', '/e5'][scope] + '/candidates/' + index + '/features/' + name,
      prefix + '/analysis/' + name);
  }
  pointerAliases.set(parent.seasonal.id, prefix + '/seasonal');
  pointerAliases.set(pattern.selection.id, prefix + '/analysis/pattern/result/selection');
  for (const [i, item] of pattern.patterns.entries()) {
    pointerAliases.set(item.assessment.id, prefix + '/analysis/pattern/result/patterns/' + i + '/assessment');
  }
  if (prior.features.climate.result) {
    pointerAliases.set(prior.features.climate.result.decisionId, prefix + '/analysis/climate/result');
  }

  const candidateFacts = upstream.facts.candidates[index], candidateEvidence = upstream.evidence.candidates[index];
  const factOrigins = new Map();
  function indexFacts(value) {
    if (value && typeof value === 'object') {
      for (const id of [value.id, value.locationId]) {
        if (typeof id === 'string' && id.startsWith(parent.natalCandidateRef) && !factOrigins.has(id)) factOrigins.set(id, value);
      }
      Object.values(value).forEach(indexFacts);
    }
  }
  indexFacts(candidateFacts);
  indexFacts(candidateEvidence);
  indexFacts(prior.features.pattern.result);
  indexFacts(parent.seasonal);
  const evidence = table(prefix + '/evidence', natal.evidence);
  const canonicalByObject = new WeakMap();
  const m7Refs = parent.dayunEvidence ? new Map([
    ['projection.candidates[' + index + ']#calendar', prefix + '/dayunEvidence/input'],
    ['projection.candidates[' + index + ']#periods', prefix + '/dayunEvidence/periods'],
    ['luck.candidates[' + index + ']#direction', prefix + '/dayunEvidence/input/direction'],
    ['luck.candidates[' + index + ']#sequence', prefix + '/dayunEvidence/periods'],
    ['luck.candidates[' + index + ']#start', prefix + '/dayunEvidence/input/modelAge'],
  ]) : new Map();

  function nativeFact(id) {
    if (factOrigins.has(id)) return factOrigins.get(id);
    if (id === parent.natalCandidateRef) return { candidateRef: id, evidenceKind: 'NATAL_CHART',
      dayMaster: candidateFacts.dayMaster, pillarRefs: natal.pillars.map(pillar => parent.natalCandidateRef + '.' + pillar.role) };
    const parts = /^(facts|genericM2)\.candidates\[(\d+)\]\.(.+)$/.exec(id);
    if (!parts) return undefined;
    check(Number(parts[2]) === index, 'E7_FOREIGN_FACT_REFERENCE', id);
    const root = parts[1] === 'facts' ? candidateFacts : upstream.facts.genericM2.candidates[index];
    return resolveReadModelPointer(root, '/' + parts[3].replace(/\[(\d+)\]/g, '.$1').replaceAll('.', '/'));
  }

  function evidencePointer(id, value) {
    check(value !== undefined, 'E7_UNKNOWN_OBSERVATION_REFERENCE', id);
    if (value !== null && typeof value === 'object' && canonicalByObject.has(value)) return canonicalByObject.get(value);
    const entry = { id, value: null };
    const local = evidence.add(id, entry);
    pointerAliases.set(id, local + '/value');
    if (value !== null && typeof value === 'object') canonicalByObject.set(value, local + '/value');
    entry.value = adapt(compactEvidence(value));
    return local + '/value';
  }

  function legacyPointer(id, origin) {
    const full = origin + id;
    if (pointerAliases.has(full)) return pointerAliases.get(full);
    const nearest = [...pointerAliases].find(([old]) => full.startsWith(old + '/'));
    if (nearest) return nearest[1] + full.slice(nearest[0].length);
    check(!/\/candidates\/(\d+)/.test(full) || [...full.matchAll(/\/candidates\/(\d+)/g)].every(match => Number(match[1]) === index),
      'E7_FOREIGN_FACT_REFERENCE', full);
    const value = resolveReadModelPointer(audit, full);
    if (value === candidateFacts) {
      return evidencePointer('m2/natal-facts', { id: candidateFacts.id, dayMaster: candidateFacts.dayMaster,
        factRefs: candidateFacts.facts.map(fact => fact.id) });
    }
    if (value === candidateEvidence) {
      return evidencePointer('m3/structural-evidence', { candidateRef: parent.natalCandidateRef,
        inputEvidenceRefs: candidateEvidence.evidence.map(fact => fact.id) });
    }
    return evidencePointer(full.slice(1), value);
  }

  function reference(id, origin) {
    if (id.startsWith('/')) return legacyPointer(id, origin);
    if (pointerAliases.has(id)) return pointerAliases.get(id);
    if (m7Refs.has(id)) return m7Refs.get(id);
    const fact = nativeFact(id);
    if (fact !== undefined) return evidencePointer(id, fact);
    if (/[>+]/.test(id)) {
      const parts = id.split(/[>+]/);
      if (parts.every(part => factOrigins.has(part) || pointerAliases.has(part))) {
        return evidencePointer(id, { kind: id.includes('>') ? 'DIRECTED_PAIR_OBSERVATION' : 'PAIR_OBSERVATION', factRefs: parts });
      }
    }
    check(!/^(chart|preview|facts|genericM2|projection|luck)\.candidates\[/.test(id), 'E7_UNKNOWN_OBSERVATION_REFERENCE', id);
    return id;
  }

  function adapt(value, origin = '', field = '') {
    if (Array.isArray(value)) return value.map(item => adapt(item, origin, field));
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, adapt(item, origin, key)]));
    }
    if (typeof value !== 'string') return value;
    check(!/^[a-z]:[\\/]|^\\\\/.test(value.toLowerCase()), 'E7_ABSOLUTE_LOCAL_PATH');
    if (value.startsWith('/') || observationLinkFields.has(field) ||
      /(?:Refs?$|FactId$|^refs$)/.test(field) && !temporalIdFields.has(field) &&
      !/(?:^[a-z]*[Ss]ource|[Ss]ourceRefs?$|[Pp]olicyRefs?$|[Rr]uleRefs?$)/.test(field)) {
      return reference(value, origin);
    }
    return value;
  }

  for (const [scope, entries] of allFeatures.entries()) for (const [name, wrapper] of entries) {
    const model = name === 'pattern' ? { ...wrapper, result: pattern } : wrapper;
    natal.analysis[name] = adapt(model, ['/e5/e3/e2', '/e5/e3', '/e5'][scope]);
  }
  natal.seasonal = adapt(natal.seasonal);
  natal.chartContext = adapt(natal.chartContext);
  natal.dayunEvidence = adapt(parent.dayunEvidence);
  natal.natalFactRefs = adapt(parent.natalFactRefs, '', 'factRefs');
  natal.purposeStatuses = adapt(parent.purposeStatuses);
  const { tongguan, climate } = parent.diagnostics;
  natal.diagnostics = {
    tongguan: adapt({ ...fields(tongguan, ['originalStatus', 'policyId', 'policyVersion', 'coexistingTargetRelations',
      'distinctTargetPositionCount', 'alternativesToSameTarget', 'interferenceObserved', 'necessity', 'effect', 'factRefs']),
      relationsRef: '/e5/candidates/' + index + '/features/tongguanAssessment/result/routes' }),
    climate: adapt({ ...fields(climate, ['policyId', 'policyVersion', 'coverage', 'status', 'reasonCode',
      'candidateProposed', 'sufficiency', 'factRefs']),
      targetObservationsRef: '/e5/candidates/' + index + '/features/climateAssessmentV2/result/targetLocations',
      alternativeStemObservationsRef: '/e5/candidates/' + index + '/features/climateAssessmentV2/result/alternativeStemLocations' }),
  };
  return { natal, adapt, prefix };
}

function projectTemporal(parent, natal, adapt, prefix) {
  const contexts = table(prefix + '/timeContexts', natal.timeContexts);
  const positions = table(prefix + '/positions', natal.positions);
  const periods = table(prefix + '/periods', natal.periods);
  const pairs = table(prefix + '/pairs', natal.pairs);
  const triads = table(prefix + '/triads', natal.triads);
  const triadGroups = table(prefix + '/triadGroups', natal.triadGroups);
  const groupRefs = new Map();
  const triadKeys = new WeakMap();

  function pairRef(row) { return pairs.get(row.key); }
  function triadRef(row) {
    return triads.get(triadKeys.get(row) ?? JSON.stringify([row.key, ...row.members.map(member =>
      member.positions.map(position => position.positionRef))]));
  }
  function addTriad(row) {
    const { members, factRefs, ...header } = row;
    const model = {
      ...header,
      members: members.map(member => ({
        branch: member.branch, positionRefs: member.positions.map(item => positions.get(item.positionRef)),
      })),
    };
    const key = JSON.stringify([row.key, ...row.members.map(member => member.positions.map(position => position.positionRef))]);
    triadKeys.set(row, key);
    const ref = triads.add(key, model);
    const groupKey = row.key + ':' + row.state;
    if (!groupRefs.has(groupKey)) {
      const group = { key: row.key, state: row.state, triadRefs: [] };
      triadGroups.add(groupKey, group);
      groupRefs.set(groupKey, group.triadRefs);
    }
    const refs = groupRefs.get(groupKey);
    if (!refs.includes(ref)) refs.push(ref);
    return ref;
  }
  for (const context of parent.timeContexts) {
    const { observations, layers, positions: _positions, ...header } = context;
    const layerModels = Object.fromEntries(analysisLayers.map(layer => {
      const { period, factRefs, ...value } = layers[layer];
      const periodRef = period ? periods.add(period.periodRef, adapt(period)) : null;
      const evidence = factRefs.filter(ref => !ref.startsWith('M7-RULE-'));
      return [layer, { ...adapt(value), periodRef,
        factRefs: [...adapt(evidence, '', 'factRefs'), ...(periodRef ? [periodRef] : [])],
        ruleRefs: factRefs.filter(ref => ref.startsWith('M7-RULE-')), }];
    }));
    const natalPositionRefs = observations.natalPositions.map((position, i) => positions.add(position.positionRef, {
      ...fields(position, ['layer', 'role', 'positionRef', 'instanceKey', 'stem', 'branch']),
      periodRef: null, factRefs: [prefix + '/pillars/' + i],
    }));
    const transitPositionRefs = observations.transitPositions.map(position => positions.add(position.positionRef, {
      ...fields(position, ['layer', 'role', 'positionRef', 'instanceKey', 'stem', 'branch',
        'stemTenGod', 'hiddenStems', 'twelveGrowth']),
      periodRef: periods.get(position.periodRef),
      factRefs: layerModels[position.layer].factRefs,
    }));
    const pairRefs = observations.pairs.map(({ positions: participants, factRefs, ...value }) => pairs.add(value.key, {
      ...value, positionRefs: participants.map(position => positions.get(position.positionRef)),
    }));
    const triadRefs = observations.triads.map(addTriad);
    const { policyId, policyVersion, status, unavailableLayers, sourceRefs, limitationCodes, dayMaster } = observations;
    contexts.add(context.timeContextRef, {
      ...adapt(header), layers: layerModels, observations: {
        policyId, policyVersion, status, unavailableLayers, sourceRefs, limitationCodes, dayMaster,
        natalPositionRefs, transitPositionRefs, pairRefs, triadRefs,
      },
    });
  }

  const mapContexts = values => values.map(context => contexts.get(context));
  const grouped = (groups, get) => ({
    common: groups.common.map(get), possible: groups.possible.map(get),
  });
  const summary = value => ({
    pairRefs: grouped(value.pairKeys, key => pairs.get(key)),
    triadGroupRefs: grouped(value.triadObservations, key => triadGroups.get(key)),
    uninspectedLayers: value.uninspectedLayers,
  });

  const { selection } = parent;
  if (selection.kind === 'COMPARE') {
    natal.selection = { kind: selection.kind, leftTimeContextRefs: mapContexts(selection.leftTimeContextRefs),
      rightTimeContextRefs: mapContexts(selection.rightTimeContextRefs) };
    natal.observationSummary = { from: summary(parent.observationSummary.from), to: summary(parent.observationSummary.to) };
  } else if (selection.kind === 'RANGE') {
    const bounds = ['fromInclusive', 'toExclusive'];
    natal.selection = { kind: selection.kind, segments: selection.segments.map(segment => ({
      ...fields(segment, bounds), timeContextRefs: mapContexts(segment.timeContextRefs),
    })) };
    natal.observationSummary = parent.observationSummary.map(segment => ({ ...fields(segment, bounds), ...summary(segment) }));
  } else {
    natal.selection = { kind: selection.kind, timeContextRefs: mapContexts(selection.timeContextRefs) };
    natal.observationSummary = summary(parent.observationSummary);
  }

  const comparison = parent.comparison;
  natal.comparison = comparison ? {
    status: comparison.status,
    alternatives: comparison.alternatives.map(item => ({
      ...fields(item, ['policyId', 'policyVersion', 'natalCandidateRef', 'status', 'unobservedLayers', 'effectStatus']),
      leftTimeContextRef: contexts.get(item.leftTimeContextRef), rightTimeContextRef: contexts.get(item.rightTimeContextRef),
      addedRefs: item.added.map(pairRef), endedRefs: item.ended.map(pairRef), maintainedRefs: item.maintained.map(pairRef),
      uncomparable: item.uncomparable.map(({ row, ...uncomparable }) => ({ ...uncomparable, pairRef: pairRef(row) })),
      triadChanges: item.triadChanges.map(({ before, after, ...change }) => ({
        ...change, beforeRef: before ? triadRef(before) : null, afterRef: after ? triadRef(after) : null,
      })),
      changedLayers: item.changedLayers.map(({ beforePeriodRef, afterPeriodRef, ...change }) => ({
        ...change,
        beforePeriodRef: beforePeriodRef ? periods.get(beforePeriodRef) : null,
        afterPeriodRef: afterPeriodRef ? periods.get(afterPeriodRef) : null,
      })),
    })),
    pairObservationRefs: Object.fromEntries(Object.entries(comparison.pairObservationKeys).map(([key, value]) => [
      key, grouped(value, item => pairs.get(item)),
    ])),
  } : null;
  return natal;
}

/** SDK-internal projection. A deserialized AUDIT or a caller-supplied chart cannot enter this path. */
export function projectReadModel(audit, identity) {
  assertIssuedE6Result(audit);
  const existing = audit.e5.e3.e2.existing;
  return {
    schemaVersion: E7_READ_MODEL_SCHEMA,
    identity,
    ...fields(audit, ['selection', 'clockPolicyId', 'query', 'status', 'hold', 'hasTimeAlternatives',
      'relationshipRows', 'limitationCodes']),
    scopes: fields(audit.scopes, ['relationshipRowsPerResponse', 'effects']),
    coverage: { ...audit.coverage, birth: { ...audit.coverage.birth, resultRef: '/birth/calculation' } },
    birth: birthResult(existing, audit.candidates.length),
    sources: audit.e5.sourceCatalog,
    candidates: audit.candidates.map((parent, index) => {
      const { natal, adapt, prefix } = buildNatal(audit, index);
      return projectTemporal(parent, natal, adapt, prefix);
    }),
  };
}

/** Check response-link closure and scope without treating the JSON as an issued calculation. */
export function assertReadModelReferences(result) {
  function visit(value, path) {
    if (typeof value === 'string' && value.startsWith('/')) {
      resolveReadModelPointer(result, value);
      const parent = /^\/candidates\/(\d+)(?:\/|$)/.exec(path);
      const target = /^\/candidates\/(\d+)(?:\/|$)/.exec(value);
      check(!parent || !target || parent[1] === target[1], 'E7_CROSS_CANDIDATE_REFERENCE', value);
    } else if (value !== null && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) visit(item, path + '/' + escape(key));
    }
  }
  visit(result, '');
  for (const [index, candidate] of result.candidates.entries()) {
    const prefix = '/candidates/' + index + '/';
    function expect(ref, table) {
      check(typeof ref === 'string' && ref.startsWith(prefix + table + '/') && /^\d+$/.test(ref.slice(prefix.length + table.length + 1)),
        'E7_REFERENCE_KIND_MISMATCH', ref);
      return resolveReadModelPointer(result, ref);
    }
    const checkPairRefs = refs => refs.forEach(ref => expect(ref, 'pairs'));
    const checkTriadRefs = refs => refs.forEach(ref => expect(ref, 'triads'));
    for (const [purpose, row] of Object.entries(candidate.purposeStatuses)) {
      const expected = prefix + 'analysis/purposeComparison/result/assessments/' + purpose;
      const target = resolveReadModelPointer(result, row.resultRef);
      check(row.resultRef === expected && target.purpose === purpose && target.status === row.status &&
        target.policyId === row.policyId && target.policyVersion === row.policyVersion, 'E7_PURPOSE_REFERENCE_MISMATCH');
    }
    for (const position of candidate.positions) {
      if (position.layer === 'NATAL') {
        const idx = candidate.pillars.findIndex(pillar => pillar.role === position.role);
        const pillar = candidate.pillars[idx];
        check(position.periodRef === null && pillar && pillar.stem === position.stem && pillar.branch === position.branch &&
          position.factRefs[0] === prefix + 'pillars/' + idx, 'E7_NATAL_POSITION_MISMATCH');
      } else {
        const period = expect(position.periodRef, 'periods');
        check(position.stem === period.stem && position.branch === period.branch &&
          position.positionRef === candidate.natalCandidateRef + '#' + period.periodRef, 'E7_POSITION_PERIOD_MISMATCH');
      }
    }
    for (const pair of candidate.pairs) {
      const participants = pair.positionRefs.map(ref => expect(ref, 'positions'));
      const natalCount = participants.filter(item => item.layer === 'NATAL').length;
      check(pair.category === ['TRANSIT_TRANSIT', 'NATAL_TRANSIT', 'NATAL_NATAL'][natalCount], 'E7_PAIR_LAYER_MISMATCH');
      const key = JSON.parse(pair.key);
      check(key[3] === participants[0].instanceKey && key[4] === participants[1].instanceKey, 'E7_PAIR_POSITION_MISMATCH');
      const symbol = pair.kind === 'STEM_COMBINATION' ? 'stem' : 'branch';
      check(participants.every((position, i) => position[symbol] === pair.symbols[i]), 'E7_PAIR_SYMBOL_MISMATCH');
    }
    for (const row of candidate.triads) for (const member of row.members) {
      check(member.positionRefs.every(ref => expect(ref, 'positions').branch === member.branch), 'E7_TRIAD_MEMBER_MISMATCH');
    }
    const triadGroupByMember = new Map();
    for (const [i, group] of candidate.triadGroups.entries()) for (const ref of group.triadRefs) {
      const triad = expect(ref, 'triads');
      check(triad.key === group.key && triad.state === group.state && !triadGroupByMember.has(ref), 'E7_TRIAD_GROUP_MISMATCH');
      triadGroupByMember.set(ref, prefix + 'triadGroups/' + i);
    }
    for (const context of candidate.timeContexts) {
      const { observations, layers } = context;
      check(context.natalCandidateRef === candidate.natalCandidateRef, 'E7_TIME_PARENT_MISMATCH');
      check(observations.natalPositionRefs.length === candidate.pillars.length && observations.natalPositionRefs.every((ref, i) =>
        expect(ref, 'positions').role === candidate.pillars[i].role), 'E7_NATAL_CONTEXT_MISMATCH');
      for (const layer of analysisLayers) {
        const period = layers[layer].periodRef;
        if (period !== null) expect(period, 'periods');
        check((period !== null) === observations.transitPositionRefs.some(ref => expect(ref, 'positions').layer === layer),
          'E7_TIME_PERIOD_MISMATCH');
      }
      for (const ref of observations.transitPositionRefs) {
        const position = expect(ref, 'positions');
        check(position.periodRef === layers[position.layer].periodRef, 'E7_TIME_PERIOD_MISMATCH');
      }
      const observed = new Set([...observations.natalPositionRefs, ...observations.transitPositionRefs]);
      checkPairRefs(observations.pairRefs);
      checkTriadRefs(observations.triadRefs);
      check(observations.pairRefs.every(ref => expect(ref, 'pairs').positionRefs.every(position => observed.has(position))),
        'E7_PAIR_CONTEXT_MISMATCH');
      check(observations.triadRefs.every(ref => expect(ref, 'triads').members.every(member =>
        member.positionRefs.every(position => observed.has(position)))), 'E7_TRIAD_CONTEXT_MISMATCH');
    }
    function checkSummary(summary, refs) {
      const observations = refs.map(ref => expect(ref, 'timeContexts').observations);
      const verify = (published, lists) => {
        const common = new Set(), possible = new Set();
        for (const ref of new Set(lists.flat())) {
          (lists.every(items => items.includes(ref)) ? common : possible).add(ref);
        }
        check(published.common.length === common.size && published.common.every(ref => common.has(ref)) &&
          published.possible.length === possible.size && published.possible.every(ref => possible.has(ref)),
        'E7_SUMMARY_CONTEXT_MISMATCH');
      };
      verify(summary.pairRefs, observations.map(context => context.pairRefs));
      verify(summary.triadGroupRefs, observations.map(context => context.triadRefs.map(ref => triadGroupByMember.get(ref))));
    }
    switch (candidate.selection.kind) {
      case 'AS_OF': checkSummary(candidate.observationSummary, candidate.selection.timeContextRefs); break;
      case 'COMPARE':
        checkSummary(candidate.observationSummary.from, candidate.selection.leftTimeContextRefs);
        checkSummary(candidate.observationSummary.to, candidate.selection.rightTimeContextRefs);
        break;
      case 'RANGE': candidate.selection.segments.forEach((segment, i) => {
        const summary = candidate.observationSummary[i];
        check(segment.fromInclusive === summary.fromInclusive && segment.toExclusive === summary.toExclusive,
          'E7_SUMMARY_CONTEXT_MISMATCH');
        checkSummary(summary, segment.timeContextRefs);
      }); break;
    }
    for (const delta of candidate.comparison?.alternatives ?? []) {
      const left = expect(delta.leftTimeContextRef, 'timeContexts'), right = expect(delta.rightTimeContextRef, 'timeContexts');
      check(candidate.selection.leftTimeContextRefs.includes(delta.leftTimeContextRef) &&
        candidate.selection.rightTimeContextRefs.includes(delta.rightTimeContextRef) &&
        (left.asOf === right.asOf ? left.timeContextRef === right.timeContextRef : left.assumptions.every(a =>
          !right.assumptions.some(b => b.boundaryRef === a.boundaryRef && b.side !== a.side))), 'E7_INCOHERENT_DIFF_CONTEXTS');
      const before = left.observations, after = right.observations;
      for (const [refs, rows] of [[delta.addedRefs, after], [delta.endedRefs, before],
        [delta.maintainedRefs, after], [delta.maintainedRefs, before]]) {
        check(refs.every(ref => rows.pairRefs.includes(ref)), 'E7_DIFF_CONTEXT_MISMATCH');
      }
      check(delta.uncomparable.every(item => (item.side === 'BEFORE' ? before : after).pairRefs.includes(item.pairRef)),
        'E7_DIFF_CONTEXT_MISMATCH');
      check(delta.triadChanges.every(item => (item.beforeRef === null || before.triadRefs.includes(item.beforeRef)) &&
        (item.afterRef === null || after.triadRefs.includes(item.afterRef))), 'E7_DIFF_CONTEXT_MISMATCH');
      check(delta.changedLayers.every(item => item.beforePeriodRef === left.layers[item.layer].periodRef &&
        item.afterPeriodRef === right.layers[item.layer].periodRef), 'E7_DIFF_PERIOD_MISMATCH');
    }
  }
  return true;
}
