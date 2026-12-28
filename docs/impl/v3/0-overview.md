# 기록 파일, 세부 장르 모음, 작은 개선: 공통 규칙 (2026-12-28)

사용자 요청: 각 서비스에서 내려받은 기록 파일을 올려 가져오기, 세부 장르에 맞춰 노래 모으기, 백로그의 작은 개선 전부. 구현 3명(A, B, C)과 나중에 블라인드 테스트 1명.

## 나눈 일과 파일

| 역할 | 일 | 고치는 파일 |
|---|---|---|
| A | 기록 파일 가져오기 | `src/ui/connect.{ts,css}`, `src/ui/listens.ts`, 새 `src/ui/history-file.ts`·`src/ui/unzip.ts`, `server/connect.ts`, `storage.ts`·`menu.ts`·`recap*.ts`에서 연동에 관한 줄 |
| B | 세부 장르 노래 모음, 처음 듣는 노래 빠르게 | `server/pool.ts`, `server/catalog.ts`, `server/config.ts`, `server/db.ts`, `server/sources.ts`, `server/upstream.ts`, `src/ui/pool-store.ts` |
| C | `옛 공식` 멈춤, 한글로 쓴 영어 제목 검색, `ResizeObserver` 경고 | `src/ui/layout.ts`와 새 워커 파일, `src/ui/tree.ts`, `src/ui/carousel.ts`, `server/search*.ts` |

- `src/ui/app.ts`, `server/routes.ts`, `server/index.ts`, `src/api/{types,client}.ts`는 함께 쓴다. 자기 일에 필요한 줄만 작게 고치고, 고치기 직전에 다시 읽는다. 파일 전체를 다시 쓰지 않는다.
- **`src/core/graph.ts`, `src/core/types.ts`, `ml/`, `test/ml-*`, `docs/impl/dl/`, `.github/`는 고치지 않는다.** (사용자가 곧 브랜치를 옮긴다. 이 파일들은 브랜치마다 다르다.) 작업 중에 `ml/`이 사라져도 정상이다.
- 문서: 자기 일의 설명은 `docs/impl/v3/{a,b,c}-*.md` 하나에 짧게 쓰고, `docs/user-guide.md`의 자기 부분만 고친다. 백로그, 작업 로그, 설계 문서, README는 메인 세션이 쓴다.

## 꼭 지킬 것

- git 쓰기 금지. 새 라이브러리 금지. 포트 5173 금지, `.data/` 금지(시험은 `DATA_DIR`을 스크래치 폴더로). 포트: A 5184, B 5185, C 5186. 내가 켠 것만 끈다.
- 외부 요청은 `server/upstream.ts`를 거친다(호스트당 1.1초에 한 번, iTunes 3.1초, User-Agent `tune/0.2`). lb-radio, top-recordings-for-artist는 쓰지 않는다. 막히면 돌아가지 않는다.
- 이름, 태어난 해, 이메일을 요청·로그·코드·테스트에 넣지 않는다. 시험 이름은 `테스트`. 로고와 브랜드 색은 쓰지 않는다. 시험 브라우저는 음소거.
- 화면 글은 짧고 쉬운 한국어. 코드 설명은 지금처럼 짧은 영어. 테스트는 Linux에서도 통과해야 한다(소수점 끝자리, 시간 한도에 기대지 않기).
- 바꾸지 않은 경우의 결과는 지금과 완전히 같아야 한다(세부 장르를 고르지 않은 추천, 새 공식의 배치 등).
