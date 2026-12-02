import type { EngineReadModel } from './e7-read-model.mjs';

export type { EngineReadModel } from './e7-read-model.mjs';
export declare const E7_PROFILE: 'ENGINE-PARITY-E7-V01';
export declare const E7_VERSION: '0.1.0';

export type JsonValue = null | boolean | number | string | JsonObject | readonly JsonValue[];
export interface JsonObject { readonly [key: string]: JsonValue }
export type ClockPolicyId = 'KR_API_PUBLISHED_KST_MODERN_1988_POST_DST_V1' |
  'KR_API_PUBLISHED_KST_MODERN_1989_2027_NO_DST_V2';
export type E6Query = Readonly<
  { kind: 'AS_OF'; asOf: string } |
  { kind: 'COMPARE' | 'RANGE'; from: string; to: string }
>;

type BirthCalendar = Readonly<{ calendar: 'GREGORIAN'; date: string; lunarDate?: never }> |
  Readonly<{ calendar: 'KOREAN_LUNAR'; date?: never; lunarDate: Readonly<{
    lunarYear: number; lunarMonth: number; lunarDay: number; leap: boolean
  }> }>;
type Birth = Readonly<{
  schemaVersion: 'manseryeok-server-analysis-request-v1';
  analysisProfileId: 'KASI-SERVER-API-ONLY-ANALYSIS-V01';
  calendarProfileId: string;
  jurisdiction: 'KR';
  timeZone: 'Asia/Seoul';
  time: string | null;
  policies: Readonly<{
    clockPolicyId: string;
    dayRollover: string;
    hourStemReference: string;
    dayHourReference?: 'STANDARD_KST';
    foldOffsetMinutes?: 540 | 600;
  }>;
  experimentalPolicyId?: string;
}> & BirthCalendar;

type E6Selection = Readonly<{
  profileId: 'ENGINE-PARITY-E6-V01';
  version: '0.1.0';
  relationPolicyId: 'E6-NATAL-TRANSIT-M2-MEMBERSHIP-V01';
  e5: JsonObject;
}>;
export interface E6Request {
  readonly schemaVersion: 'manseryeok-engine-e6-request-v1';
  readonly selection: E6Selection;
  readonly birth: Birth;
  readonly clockPolicyId: ClockPolicyId;
  readonly query: E6Query;
  readonly dayun?: Readonly<{ traditionalSex?: 'MALE' | 'FEMALE'; count?: number }>;
}

export interface E6Audit {
  readonly schemaVersion: 'manseryeok-engine-e6-result-v1';
  readonly selection: E6Selection;
  readonly clockPolicyId: ClockPolicyId;
  readonly query: E6Query;
  readonly scopes: JsonObject;
  readonly e5: JsonObject;
  readonly coverage: JsonObject;
  readonly hasTimeAlternatives: boolean;
  readonly hold: JsonObject | null;
  readonly status: string;
  readonly limitationCodes: readonly string[];
  readonly relationshipRows: number;
  readonly candidates: readonly JsonObject[];
}

export interface EngineSdkIdentity {
  readonly sdkProfileId: 'ENGINE-PARITY-E7-V01';
  readonly sdkVersion: '0.1.0';
  readonly sourceRevision: string;
  readonly manifestSha256: string;
  readonly dataPackSha256: string;
  readonly dataPackId: string;
  readonly dataPackVersion: string;
}
export type EngineView = 'READ_MODEL' | 'AUDIT';
export interface EngineSdk {
  readonly identity: EngineSdkIdentity;
  calculate(request: E6Request, view?: 'READ_MODEL'): EngineReadModel;
  calculate(request: E6Request, view: 'AUDIT'): E6Audit;
  calculate(request: E6Request, view: EngineView): EngineReadModel | E6Audit;
  close(): void;
}

export interface OpenEngineSdkOptions {
  readonly manifestSha256: string;
  readonly dataDirectory: string;
}
export declare function openEngineSdk(options: OpenEngineSdkOptions): Promise<EngineSdk>;
export declare function verifyE7Package(directory: string, pin: string): Promise<JsonObject>;
export declare function runE7Package(directory: string, args: readonly string[]): Promise<Readonly<{
  status: 'VERIFIED' | 'RESTORED';
  files: number;
  sourceRevision?: string;
  dataPackRestored?: boolean;
}>>;
