# 구현 지시서 개요 (백로그 1~7번, 에이전트 4개)

작성일: 2026-12-26. 이 폴더(`docs/impl/`)의 문서는 Sonnet 에이전트가 **읽은 그대로 바로 구현**하도록 쓴 지시서다. 에이전트 하나가 문서 하나를 맡는다.

## 1. 문서와 담당

| 에이전트 | 문서 | 백로그 항목 | 한 줄 요약 |
|---|---|---|---|
| A | [A-screen-polish.md](A-screen-polish.md) | 1, 7, 3(맨 마지막), 후속(알림 겹침, 작은 노드 조준) | 옛 공식 휴대폰 배치, 재생 바를 미리듣기와 연결, 다른 환경 확인 |
| B | [B-korean-evidence-server.md](B-korean-evidence-server.md) | 2, 후속(뺀 곡을 서버 모음에서 빼기, 가입 가수 추천 장르, 새로고침 변동) | 비아이돌 한국 노래 근거 보강과 서버 쪽 정리 |
| C | [C-recap-genre-groups.md](C-recap-genre-groups.md) | 4, 5 | 리캡 Top 10, 장르 그룹 반투명 원 |
| D | [D-platform-connect.md](D-platform-connect.md) | 6 | ListenBrainz 들은 기록 가져오기 (Last.fm은 약관 때문에 `준비 중`) |

## 2. 시작하는 법 (사용자가 할 일)

각 에이전트에게 이렇게 한 줄로 시킨다.

```
/Users/jiwonhan/git/tune/docs/impl/00-overview.md 와 docs/impl/<담당 문서>.md 를 읽고 그대로 구현해.
```

## 3. 모든 에이전트 공통 규칙

1. **git 쓰기 금지.** commit, push, branch, PR은 사용자만 한다. `git status`, `git diff` 같은 읽기만 한다.
2. **개인정보 금지.** 이름, 이메일, 태어난 해를 요청, 로그, 코드, 테스트에 넣지 않는다.
3. **외부 요청 속도.** 호스트당 1.1초에 1번, iTunes는 3.1초에 1번. 봇 차단 페이지("Verifying your browser")는 우회하지 않는다. `lb-radio`, `stats`, `top-recordings-for-artist`는 쓰지 않는다.
4. **브랜드 자산 금지.** Apple이나 다른 플랫폼의 로고, 아이콘, 고유 이미지를 쓰지 않는다(플랫폼은 글자 타일).
5. **서버.** 5173 포트는 사용자가 쓴다. 확인용 서버는 다른 포트(A 5181, B 5402, C 5403, D 5404)와 임시 `DATA_DIR`로 띄우고, 끝나면 그 pid만 끈다.
6. **명령은 1분 안쪽.** 오래 걸리는 것은 나눠서 한다.
7. **테스트.** 기존 테스트는 모두 통과해야 하고, 새 동작에는 테스트를 더한다. 끝나기 전에 `npm test`, `npx tsc --noEmit`, `npm run build`를 돌린다.
8. **공유 파일은 작게, 고치기 직전에 다시 읽고.** 다른 에이전트가 같은 시간에 고친다. 파일 전체를 다시 쓰지 않는다.
9. **문서.** 바꾼 동작은 `docs/user-guide.md`, 해당 설계 문서, `docs/backlog.md`(완료 표시), 작업 로그(`docs/2026-12-26-work-log.md`의 새 절)에 적는다. README는 기능 표에 자기 기능 줄만 더하거나 고친다(D는 개인정보 줄도 고친다. 그대로 두면 틀린 문장이 되기 때문).
10. **막히면 멈추고 묻는다.** 지시서와 실제 코드가 다르면 코드를 기준으로 가장 작은 변경을 하고, 무엇이 달랐는지 작업 로그에 적는다. 다운로드, 계정, API 키가 필요하면 사용자에게 묻는다.

## 4. 파일 담당 (충돌 방지)

각 문서의 "파일 담당" 절이 정본이다. 요약:

| 파일 | 담당 | 다른 에이전트 |
|---|---|---|
| `src/ui/layout.ts`, `src/ui/labels.ts`, `src/ui/lens.ts` | A | 읽기만 |
| `src/ui/playbar.ts/.css`, `src/ui/preview.ts/.css` | A | 읽기만 |
| `server/pool.ts`, `server/sources.ts`, `server/catalog.ts`, `server/search.ts`, `src/core/graph.ts` | B | 읽기만 |
| 새 `src/core/recap.ts`, `src/core/groups.ts`, `src/ui/recap.ts`, `src/ui/groups.ts`, `src/ui/taste-rank.ts` | C | 읽기만 |
| 새 `server/connect*.ts`, `src/ui/connect.ts/.css` | D | 읽기만 |
| `src/ui/tree.ts` | 공유 | A는 배치·조준 부분, C는 배경 층 하나만 |
| `server/routes.ts` | 공유 | B는 `/api/pool` 처리, D는 새 연동 주소 추가만 |
| `server/config.ts`의 `SCHEMA_VERSION`, `server/db.ts` | 공유 | 아래 5절 규칙 |
| `src/ui/app.ts`, `src/ui/storage.ts`, `src/api/client.ts`, `src/core/types.ts`, `src/core/index.ts`, `src/ui/style.css`, `src/ui/menu.ts`, `server/upstream.ts`, `server/index.ts` | 공유 | 필요한 줄만 더함 |
| 프로필 메뉴 항목 목록(테스트가 전체 목록을 확인함) | 공유 | C는 `리캡 보기`를 더하고, D는 문구를 바꿀 수 있다. 나중에 끝나는 쪽이 그 테스트의 기대 목록을 맞춘다 |
| `src/ui/panel.ts`(추천된 까닭), `src/api/types.ts` | 공유 | B가 관계 근거 표시를 더함 |
| `app.ts`의 `createLegend()` 범례 목록 | 공유 | B는 `key-dashed` 문구만, C는 줄 추가만 |
| 처음 넣는 노래 데이터(`npm run bootstrap` 결과) | B | 다른 에이전트는 다시 만들지 않는다 |
| 설계 문서의 새 장 번호 | 공유 | 고치기 직전에 마지막 장 번호를 읽고 다음 번호를 쓴다 |
| 문서 | 공유 | 자기 절만 더함 |

## 5. 겹치는 곳 규칙

- **SCHEMA_VERSION:** 지금 5. D는 바꾸지 않는다(서버에 저장하지 않음). B가 표를 바꾸면, 고치기 직전에 값을 다시 읽어 **그때 값 + 1**로 올린다. 둘 다 올리면 결과는 7이 되며 그것이 맞다. 설계 문서의 `PRAGMA user_version` 줄도 같이 고친다.
- **들은 기록:** D가 끝나면 `app.ts`의 `history`는 앱에서 누른 기록만 뜻하고, 가져온 기록까지 합친 것은 D의 `counted()`다. 리캡(C)과 노래 모음 요청(B, D)은 `counted()`를 써야 한다. **C와 D 중 나중에 끝나는 에이전트가** 리캡에 넘기는 기록을 `counted()`로 맞춘다. `api.pool({ taste, history: ... })` 줄은 B와 D가 함께 고치므로, 고치기 직전에 다시 읽고 상대가 더한 값(B의 뺀 곡 id 등)을 지우지 않는다.
- **재생 바와 알림:** A만 고친다.
- **B의 새 연결이 A의 휴대폰 배치 테스트에 주는 영향:** B가 곡 사이 연결을 더하면 옛 공식 그래프 모양이 바뀌어 A의 `test/ui-layout-phone.test.ts` 기준(가장자리에 몰린 장면 16개 이하 등)을 넘을 수 있다. 그때는 기준을 느슨하게 하지 말고 숫자를 작업 로그에 적고 사용자에게 알린다.
- **tree.ts:** A는 돋보기 상수, 상태 변수 두 개, `pointermove`/`pointerleave`, `step()`의 `hold` 줄만, C는 배경 층과 `place()` 첫 줄, `update()`/`finish()`의 한 줄, `setGroups`만 고친다.

## 6. 진행 순서

1. A, B, C, D를 동시에 시작한다.
2. 넷 다 끝나면 한 에이전트(또는 사용자)가 전체 `npm test`, `npx tsc --noEmit`, `npm run build`, `npm run smoke`를 돌린다.
3. 마지막으로 A 문서의 "3번: 다른 환경 확인" 절을 한다.
4. 사용자가 git으로 커밋한다.
