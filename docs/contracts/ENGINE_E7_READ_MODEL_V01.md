# E7 경량 읽기 계약 v1

`READ_MODEL`은 E6가 이미 발급한 원국·운·관계·불확실성을 조회한다. `AUDIT`은 기존 E6 전체 응답이다. 두 뷰는 같은 요청 검증과 계산을 사용한다. 아래 필드의 대응은 최초 구현 전에 고정했다.

| E6/AUDIT 원본 위치 | READ_MODEL 위치와 타입 | 보존할 결과 및 생략할 상세 |
|---|---|---|
| E7 초기화 시 확정한 코드 manifest·데이터팩 | `identity` 객체 | 검증한 제품·코드·자료 식별자 및 버전. 로컬 경로와 데이터 원문은 제공하지 않는다. |
| 루트의 선택, 조회, 상태, 한계, 상한 근거 | `selection`, `clockPolicyId`, `query`, `coverage`, `status`, `hold`, `hasTimeAlternatives`, `relationshipRows`, `limitationCodes`, `scopes` | 정책 선택·요청 범위·미발급·상한·대안 의미. 기존 중첩별 pointer 루트는 필요하지 않다. |
| E2 `existing`의 출생 상태, `calculation`, `holds`, `timeResolution` | `birth` 객체 | 실제 출생 계산 상태와 사용 가능한 입력 정규화·시계·정책·경계·보류 이유. 데이터 소스의 원문이나 연구 설명서를 붙이지 않는다. |
| E6 `candidates[i].pillars`, `seasonal`, `classifications`, `natalFactRefs` | `candidates[i]`의 같은 필드 | 네 기둥 역할·천간·지지, 다중 원국 ID, 한 원국 안의 계절 대안, 위치별 오행/십성 및 근거. 반복된 기둥별 분류는 분류표에서 조회한다. |
| E2 `candidates[i].features`, E3 `patternRules`, E5 `features` | `candidates[i].analysis`의 기능별 객체 | M2 장간·십이운성·공망·신살, E1 강약·억부, M4 격국 선택/효력 상태, 기존 조후, E3 격국 규칙, E5 격국 v2·조후·통관·목적별 실제 결과의 적용 정책 및 한계. 전체 M2 설명·연구 저널과 M4 진단의 반복 전개는 감사 응답에서 제공한다. 원국 관계는 시간 관계표에 별도 범주로 보존한다. |
| E6 `purposeStatuses`, `diagnostics` | `candidates[i].purposeStatuses`, `diagnostics`의 목적별 객체 | 후보 상태·대안·반대 근거·경합·필요성/효력 미평가를 보존한다. 통관 경로·간섭과 조후 관측 위치 상세는 `analysis`의 근거 링크를 이용한다. |
| E6 `timeContexts`의 선택·운 계층·관계, 후보의 `dayunEvidence` | `candidates[i].timeContexts` 배열, `periods`, `positions`, `pairs`, `triads`, `dayunEvidence` | 조회 시각, 시간·출생 후보 계보, 불확실 경계의 동시 가능성, 운 상태와 후보 간지·기간·경계 출처, 각 운 위치의 분류, 관계 유형·실제 위치·구성원·효력 미평가. 같은 위치와 기간을 문맥마다 재직렬화하지 않는다. |
| E6 `selection`, `observationSummary`, `comparison` | `candidates[i]`의 같은 필드 | 구간·시점별 가능한 문맥, 대안 간 공통/가능 관측, 추가·종료·유지·비교 불가·삼합삼회 구성 변화 및 운 변경 근거. 동일 상세 관계는 포인터로 조회한다. |

## 참조

- `/…` 형식은 READ_MODEL 응답 루트를 기준으로 해석하는 [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901)다. 응답 객체에 이미 들어 있는 후보·시간 문맥·기간·위치·관계·근거를 가리킨다. E6 또는 E5 중첩의 루트를 적용할 필요가 없다.
- `natalCandidateRef`, 문맥의 `timeContextRef`, 기간 표의 `periodRef`, 위치 표의 `positionRef`는 기존 식별 문자열이다. 선택·시간 계층·비교와 위치 행에서 이 이름으로 연결하는 필드는 응답 내 JSON Pointer다. 관계 `key`와 `shapeKey`는 각각 위치·기간 인스턴스와 관계 형태의 키다. 관계와 기간의 표 순번은 응답 간 식별자가 아니다.
- 규칙·정책·출처 문자열은 원래 namespace의 ID다. 파일 경로처럼 보이는 구현 근거와 출처 URL도 그 종류의 ID다. 원본 본문이나 경로의 로컬 위치를 읽는 권한이 아니다. 기존 결과에서 코드로 표현된 지원·충돌·미평가 상태를 유지한다.
- E1~E5 내부 근거를 참조하는 소비 필드는 원래 발급 근거 ID를 보존하고 응답 내 근거 대상을 포인터로 읽을 수 있다. 근거의 일부가 넓은 모듈 결과를 가리킬 때는 해당 판단과 소비 필드, 두 상태의 범위에 필요한 관측만 노출한다.
- READ_MODEL은 공개 입력 DTO가 아니다. 엔진은 요청으로 다시 계산해 근거를 발급한다.

각 시점의 `layers.MONTHLY.periodRef`를 해석하면 간지, 시작·종료, 경계 근거를 한 번에 얻는다. 상태가 `NEEDS_DATA`인 운도 E6가 간지를 알고 있으면 기간 행이 있다. 이 경우 미확정 끝점이 `null`이며 `missingData`를 함께 읽는다. `observations.pairRefs`와 `triadRefs`는 해당 시점의 관측을 직접 가리킨다. 관계의 근거는 참여 위치에서 원국 기둥 또는 운 기간으로 이어진다.

비교의 `addedRefs`, `endedRefs`, `maintainedRefs`는 실제 관계 행을 가리킨다. 비교 불가 목록의 `pairRef`는 어느 쪽에서 관측했는지와 누락 계층을 함께 제공한다. 배치가 달라질 수 있는 삼합·삼회는 `triadChanges`의 양쪽 링크에서 별도로 읽는다. `observationSummary`의 `triadGroupRefs`는 E6에서 공통·가능 관측으로 집계한 관계 키와 상태를 그룹으로 가리킨다. 그룹의 여러 구성 중 해당 문맥에서 발급된 구성은 문맥의 `triadRefs`에서 확인한다.

`analysis` 안에 보존한 규칙·출처·상태 설명은 원래 정책의 명명 규칙을 따른다. `sources.climate`에는 E5가 응답에 포함하던 조후 출처 카탈로그가 있다. 대운·세운·월운의 적용 규칙은 각 계층의 `policyId`, `policyVersion`, `ruleRefs`를 읽는다. 공통 출처로 같은 사건을 독립 관측했음을 판정하지 않는다.

`assertReadModelReferences`는 소비 결과의 포인터 유효성과 후보·위치·기간·시점·비교의 연결을 확인한다. 직렬화된 JSON의 링크를 확인해도 원국 계산을 다시 발급할 권한은 생기지 않는다.

[스키마](engine-e7-read-model-v1.schema.json) · [타입](../../scripts/engine/e7-read-model.d.mts)
