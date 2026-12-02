import type { ClockPolicyId, E6Audit, E6Query, EngineSdkIdentity, JsonObject, JsonValue } from './e7-package.mjs';

export declare const E7_READ_MODEL_SCHEMA: 'manseryeok-engine-e7-read-model-v1';
export type ReadPointer = `/${string}`;
export type PillarRole = 'year' | 'month' | 'day' | 'hour';
export type TransitLayer = 'DAEUN' | 'SEYUN' | 'MONTHLY';
export type RelationCategory = 'NATAL_NATAL' | 'NATAL_TRANSIT' | 'TRANSIT_TRANSIT';

export interface ReadPillar {
  readonly role: PillarRole;
  readonly stem: string;
  readonly branch: string;
}
export interface ReadPeriod {
  readonly periodRef: string;
  readonly stem: string;
  readonly branch: string;
  readonly fromInclusive: string | null;
  readonly toExclusive: string | null;
  readonly nominalConvention: string;
  readonly ordinal?: number;
  readonly yearLabel?: number;
  readonly boundaries: Readonly<{ opensAt: JsonObject | null; closesAt: JsonObject | null }>;
}
export interface ReadPosition {
  readonly layer: 'NATAL' | TransitLayer;
  readonly role: PillarRole | null;
  readonly positionRef: string;
  readonly instanceKey: string;
  readonly periodRef: ReadPointer | null;
  readonly stem: string;
  readonly branch: string;
  readonly stemTenGod?: string;
  readonly hiddenStems?: readonly JsonObject[];
  readonly twelveGrowth?: JsonObject | string;
  readonly factRefs: readonly ReadPointer[];
}
export interface ReadPair {
  readonly key: string;
  readonly shapeKey: string;
  readonly category: RelationCategory;
  readonly kind: string;
  readonly orientation: string;
  readonly symbols: readonly [string, string];
  readonly positionRefs: readonly [ReadPointer, ReadPointer];
  readonly ruleId: string;
  readonly sourceRefs: readonly string[];
  readonly effectStatus: 'NOT_EVALUATED';
}
export interface ReadTriad {
  readonly key: string;
  readonly category: RelationCategory;
  readonly definitionId: string;
  readonly family: 'SANHE' | 'SANHUI';
  readonly namedElement: string;
  readonly state: 'THREE_DISTINCT_MEMBERS' | 'TWO_DISTINCT_MEMBERS';
  readonly distinctMemberCount: 2 | 3;
  readonly partialKind: string | null;
  readonly members: readonly Readonly<{ branch: string; positionRefs: readonly ReadPointer[] }>[];
  readonly missingBranches: readonly string[];
  readonly natalCompletion: string;
  readonly includesNewNatalCompletion: boolean;
  readonly ruleId: string;
  readonly policyId: string;
  readonly sourceRefs: readonly string[];
  readonly effectStatus: 'NOT_EVALUATED';
}
export interface ReadTriadGroup {
  readonly key: string;
  readonly state: ReadTriad['state'];
  readonly triadRefs: readonly ReadPointer[];
}
export interface ReadLayer {
  readonly layer: TransitLayer;
  readonly policyId: string;
  readonly policyVersion: string;
  readonly status: string;
  readonly periodRef: ReadPointer | null;
  readonly factRefs: readonly ReadPointer[];
  readonly ruleRefs: readonly string[];
  readonly sourceRefs: readonly string[];
  readonly missingData: readonly JsonObject[];
  readonly limitationCodes: readonly string[];
  readonly condition?: JsonObject | null;
  readonly calendarYearPillar?: Readonly<{ stem: string; branch: string }>;
  readonly kisanEvent?: JsonObject;
}
export interface ReadObservations {
  readonly policyId: string;
  readonly policyVersion: string;
  readonly status: 'PARTIAL' | 'OBSERVED' | 'OBSERVED_NO_RELATIONS';
  readonly dayMaster: string;
  readonly unavailableLayers: readonly TransitLayer[];
  readonly sourceRefs: readonly string[];
  readonly limitationCodes: readonly string[];
  readonly natalPositionRefs: readonly ReadPointer[];
  readonly transitPositionRefs: readonly ReadPointer[];
  readonly pairRefs: readonly ReadPointer[];
  readonly triadRefs: readonly ReadPointer[];
}
export interface ReadTimeContext {
  readonly natalCandidateRef: string;
  readonly timeContextRef: string;
  readonly asOf: string;
  readonly clockPolicyId: ClockPolicyId;
  readonly clockPolicyVersion: string;
  readonly birthRelation: string;
  readonly assumptions: readonly JsonObject[];
  readonly layers: Readonly<Record<TransitLayer, ReadLayer>>;
  readonly unavailableLayers: readonly TransitLayer[];
  readonly limitationCodes: readonly string[];
  readonly observations: ReadObservations;
}
export interface ReadRangeSegment {
  readonly fromInclusive: string;
  readonly toExclusive: string;
}
export type ReadSelection = Readonly<
  { kind: 'AS_OF'; timeContextRefs: readonly ReadPointer[] } |
  { kind: 'COMPARE'; leftTimeContextRefs: readonly ReadPointer[]; rightTimeContextRefs: readonly ReadPointer[] } |
  { kind: 'RANGE'; segments: readonly (ReadRangeSegment & Readonly<{ timeContextRefs: readonly ReadPointer[] }>)[] }
>;
export interface ReadObservationGroup {
  readonly common: readonly ReadPointer[];
  readonly possible: readonly ReadPointer[];
}
export interface ReadObservationSummary {
  readonly pairRefs: ReadObservationGroup;
  readonly triadGroupRefs: ReadObservationGroup;
  readonly uninspectedLayers: readonly TransitLayer[];
}
export interface ReadDiff {
  readonly policyId: string;
  readonly policyVersion: string;
  readonly natalCandidateRef: string;
  readonly status: 'COMPARED' | 'PARTIAL';
  readonly unobservedLayers: readonly TransitLayer[];
  readonly effectStatus: 'NOT_EVALUATED';
  readonly leftTimeContextRef: ReadPointer;
  readonly rightTimeContextRef: ReadPointer;
  readonly addedRefs: readonly ReadPointer[];
  readonly endedRefs: readonly ReadPointer[];
  readonly maintainedRefs: readonly ReadPointer[];
  readonly uncomparable: readonly Readonly<{ side: 'BEFORE' | 'AFTER'; pairRef: ReadPointer;
    missingLayers: readonly TransitLayer[] }>[];
  readonly triadChanges: readonly Readonly<{ key: string; status: 'UNCOMPARABLE' | 'MAINTAINED' | 'ADDED' | 'ENDED' | 'CHANGED';
    beforeRef: ReadPointer | null; afterRef: ReadPointer | null; unobservedLayers: readonly TransitLayer[];
    observedMembersSame: boolean }>[];
  readonly changedLayers: readonly Readonly<{ layer: TransitLayer; status: 'UNCOMPARABLE' | 'PERIOD_INSTANCE_CHANGED';
    beforePeriodRef: ReadPointer | null; afterPeriodRef: ReadPointer | null }>[];
}
export interface ReadComparison {
  readonly status: 'COMPARED' | 'PARTIAL' | 'NOT_COMPARABLE';
  readonly alternatives: readonly ReadDiff[];
  readonly pairObservationRefs: Readonly<Record<'added' | 'ended' | 'maintained', ReadObservationGroup>>;
}
export interface ReadFeature {
  readonly featureId: string;
  readonly availability: string;
  readonly policyId: string;
  readonly policyVersion: string;
  readonly result: JsonValue;
  readonly factRefs: readonly ReadPointer[];
  readonly limitationCodes: readonly string[];
}
export type ReadFeatureName = 'hiddenStems' | 'twelveStages' | 'relations' | 'gongmang' | 'sinsal' | 'strength' |
  'eokbu' | 'climate' | 'pattern' | 'patternRules' | 'patternAssessmentV2' | 'climateAssessmentV2' |
  'tongguanAssessment' | 'purposeComparison';
export type Purpose = 'EOKBU' | 'CLIMATE' | 'PATTERN' | 'TONGGUAN';
export interface ReadCandidate {
  readonly natalCandidateRef: string;
  readonly pillars: readonly [ReadPillar, ReadPillar, ReadPillar, ReadPillar];
  readonly seasonal: JsonObject;
  readonly classifications: readonly JsonObject[];
  readonly chartContext: JsonObject;
  readonly analysis: Readonly<Record<ReadFeatureName, ReadFeature>>;
  readonly evidence: readonly Readonly<{ id: string; value: JsonValue }>[];
  readonly positions: readonly ReadPosition[];
  readonly periods: readonly ReadPeriod[];
  readonly pairs: readonly ReadPair[];
  readonly triads: readonly ReadTriad[];
  readonly triadGroups: readonly ReadTriadGroup[];
  readonly timeContexts: readonly ReadTimeContext[];
  readonly dayunEvidence: JsonObject | null;
  readonly natalFactRefs: readonly ReadPointer[];
  readonly purposeStatuses: Readonly<Record<Purpose, Readonly<{
    status: string; policyId: string; policyVersion: string; resultRef: ReadPointer
  }>>>;
  readonly diagnostics: Readonly<{ tongguan: JsonObject; climate: JsonObject }>;
  readonly selection: ReadSelection;
  readonly observationSummary: ReadObservationSummary | Readonly<{ from: ReadObservationSummary; to: ReadObservationSummary }> |
    readonly (ReadRangeSegment & ReadObservationSummary)[];
  readonly comparison: ReadComparison | null;
}
export interface EngineReadModel {
  readonly schemaVersion: typeof E7_READ_MODEL_SCHEMA;
  readonly identity: EngineSdkIdentity;
  readonly selection: E6Audit['selection'];
  readonly clockPolicyId: ClockPolicyId;
  readonly query: E6Query;
  readonly status: 'AVAILABLE' | 'PARTIAL' | 'LIMIT_EXCEEDED' | 'NATAL_UNAVAILABLE';
  readonly hold: JsonObject | null;
  readonly hasTimeAlternatives: boolean;
  readonly relationshipRows: number;
  readonly limitationCodes: readonly string[];
  readonly scopes: Readonly<{ relationshipRowsPerResponse: 8192; effects: readonly string[] }>;
  readonly coverage: JsonObject;
  readonly birth: Readonly<{ status: string; calculation: JsonObject | null; holds: readonly JsonObject[];
    conditionals: readonly JsonObject[]; limitations: readonly string[]; timeResolution: JsonObject | null }>;
  readonly sources: JsonObject;
  readonly candidates: readonly ReadCandidate[];
}
export declare function resolveReadModelPointer(result: unknown, pointer: string): JsonValue;
export declare function assertReadModelReferences(result: EngineReadModel): true;
