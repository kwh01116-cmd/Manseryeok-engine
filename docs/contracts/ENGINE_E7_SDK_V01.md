# E7 독립 Node 22 SDK

`ENGINE-PARITY-E7-V01/0.1.0`은 초기화 때 검증한 E6 엔진과 승인된 서버 데이터팩을 같은 핸들에서 재사용한다. 복원본에서는 E6 요청 Schema와 감사 응답 계약을 `e6/docs/contracts/`에서 확인한다. [E6 요청 Schema](engine-e6-request-v1.schema.json) · [E6 API](ENGINE_E6_API_V01.md)

## 시작하기

다른 Node 22 프로젝트의 ESM 파일에서 복원한 코드 디렉터리의 `engine.mjs`를 가져온다. 코드 manifest 핀과 서버 데이터팩 경로는 배치 환경에서 제공한다. 핀은 해당 코드 패키지에서 다시 조회한 값으로 대체하지 말고 검증한 빌드 기록에서 가져온다.

```js
import { openEngineSdk } from './internal-engine/engine.mjs';

const sdk = await openEngineSdk({ manifestSha256, dataDirectory });
try {
  const preview = sdk.calculate(asOfRequest);
  const details = sdk.calculate(comparisonRequest, 'AUDIT');
  console.log(preview.status, details.status);
} finally {
  sdk.close();
}
```

[실행 예제](examples/engine-e7-sdk-example.mjs)는 복원 경로의 가상 출생 요청을 읽고 지정한 view의 JSON을 출력한다. `engine.d.mts`로 요청·핸들·경량 결과 타입을 참조한다.

## 핸들

| API | 동작 |
| --- | --- |
| `await openEngineSdk({ manifestSha256, dataDirectory })` | Node 22와 외부 코드 핀을 확인한 뒤 중첩 패키지와 승인 팩을 검증한다. 검증 실패 시 핸들 발급 없이 거절한다. |
| `sdk.identity` | 고정된 SDK 정책 버전, 소스 리비전, 코드 SHA-256, 승인 팩 ID·버전·지문을 반환한다. |
| `sdk.calculate(request, 'READ_MODEL')` | 기본 view. 발급된 E6 결과를 구조화해 [경량 계약](ENGINE_E7_READ_MODEL_V01.md)으로 반환한다. |
| `sdk.calculate(request, 'AUDIT')` | 같은 E6 감사 결과를 기존 [E6 계약](ENGINE_E6_API_V01.md)의 JSON 형태대로 반환한다. |
| `sdk.close()` | 이 핸들의 계산 참조를 해제한다. 재호출해도 상태가 유지되며 이후 계산은 `E7_SDK_CLOSED`로 거절한다. |

계산과 투영은 동기식이다. 유효하지 않은 view는 `E7_VIEW_REQUIRED`, 유효하지 않은 생년·시계·조회 정책은 E6의 기존 검증 오류를 반환한다. 둘 다 핸들을 닫지 않는다. 원국을 발급할 수 없거나 조회 자료가 부족한 결과는 E6가 발급한 상태 그대로 반환한다. 출생 시각 미상 및 성별 생략은 기존 요청 규칙을 따른다. 조회 시각과 시계 정책은 매 요청에 지정한다.

팩은 초기화에서 검증한 메모리 자료와 핸들별 달력 인덱스로 유지한다. 응답은 모든 하위 값을 읽기 전용으로 반환한다. 처리 중 요청 간 공유 결과 캐시는 없다. 같은 핸들의 이후 계산에는 디스크의 변경 사항이 반영되지 않는다. 새 초기화는 코드와 데이터를 다시 검증한다.

설치 운영자는 신뢰한 `engine.mjs` 진입 파일을 사용하고 초기 검증 및 import 도중 코드 스냅샷에 쓰기가 일어나지 않도록 관리한다. 새 코드 버전은 별도 디렉터리에 설치한다. 한 프로세스에서 이미 import한 동일 경로를 다른 핀으로 열면 Node 모듈 URL 캐시의 혼입을 차단하기 위해 `E7_CODE_VERSION_RELOCATION_REQUIRED`로 거절한다. `close()`는 핸들의 데이터 접근을 끝내며 Node의 이미 로드된 모듈 캐시는 프로세스 수명을 따른다.

## 빌드 및 복원

검증할 커밋의 깨끗한 작업 트리에서 Node 22로 패키지를 만든다. 복원은 코드와 데이터 경로를 분리하고 새 목적지에만 쓴다.

```powershell
$revision = (git rev-parse HEAD).Trim()
node scripts/engine/build-e7.mjs --source-revision $revision --out ..\.private\engine-e7-code
$code = (Resolve-Path ..\.private\engine-e7-code).Path
$pin = '<빌드 출력의 manifestSha256>'
$pack = (Resolve-Path .private\sprint5-20261115\api-only-pack-review-a).Path
node "$code\engine.mjs" restore --manifest-sha $pin --out ..\.private\engine-e7-restored --data-pack $pack --data-out ..\.private\engine-e7-data
$restored = (Resolve-Path ..\.private\engine-e7-restored).Path
$data = (Resolve-Path ..\.private\engine-e7-data).Path
node "$restored\docs\contracts\examples\engine-e7-sdk-example.mjs" $pin $data READ_MODEL
node "$restored\docs\contracts\examples\engine-e7-sdk-example.mjs" $pin $data AUDIT
```

SDK 실행에 Git, npm, 외부 서비스 또는 API 키는 필요하지 않다. 코드는 [기존 E6 실행 계약](ENGINE_E6_API_V01.md)을 내부에 유지하며, 기존 E6 CLI 진입점과 기본 응답은 각각 유지한다. 서버 전용 자료의 기존 이용 조건이 적용된다.
