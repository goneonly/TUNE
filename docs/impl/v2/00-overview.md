# 구현 지시서 v2 개요

작성일: 2026-12-26. 여섯 가지 일을 **1번부터 6번 순서대로** 한다. 뒤 문서는 앞 문서가 적용된 상태를 기준으로 쓰였다.

| 순서 | 문서 | 하는 일 |
|---|---|---|
| 1 | [1-category-recs.md](1-category-recs.md) | 상단바에서 종합 + 가장 많이 들은 장르 Top 3을 골라 추천받기 |
| 2 | [2-platform-recap.md](2-platform-recap.md) | 연결한 플랫폼(ListenBrainz)의 정보로 만드는 리캡 |
| 3 | [3-fullview-hover.md](3-fullview-hover.md) | `전체 보기`에서는 돋보기 없이 올린 노드만 크게 |
| 4 | [4-search-intent.md](4-search-intent.md) | 노래 / 가수 / 노래 + 가수를 가려서 검색 |
| 5 | [5-genre-layout.md](5-genre-layout.md) | 같은 장르끼리 모이는 그래프 배치 |
| 6 | [6-genre-subdivision.md](6-genre-subdivision.md) | MusicBrainz 공식 이름을 따르는 작은 장르 |

## 하는 방법

1. 문서 하나를 처음부터 끝까지 읽고, 적힌 순서대로 고친다. 코드는 적힌 그대로 넣는다.
2. 고칠 자리는 줄 번호가 아니라 문서에 적힌 **찾을 글**로 찾는다. 정확히 한 번 나와야 한다. 아니면 멈추고 무엇이 다른지 알린다.
3. 문서 하나를 끝낼 때마다 `npx tsc --noEmit`, `npm test`, `npm run build`를 돌리고, 통과해야 다음으로 간다.
4. 여섯 개를 여러 에이전트가 동시에 하지 않는다. 같은 파일(`app.ts`, `recap.ts`, `core/index.ts`)을 고친다.

## 지킬 것

- git 쓰기(커밋, 푸시, 브랜치)는 사용자만 한다.
- 개인정보를 요청, 로그, 코드에 넣지 않는다.
- 외부 서비스는 호스트당 1.1초에 한 번(iTunes 3.1초)만 부르고, 차단 화면을 우회하지 않는다.
- 새 의존성이나 내려받기 없이 한다. 브랜드 로고를 쓰지 않는다.
- 5173 포트는 사용자 것이다. 확인용 서버는 다른 포트와 임시 `DATA_DIR`로 띄우고 자기 것만 끈다.
- 테스트 브라우저는 항상 음소거한다.

컴퓨터가 바쁘면 시간을 재는 기존 테스트 두 개(`core-real-data`의 `random tastes…`, `ui-layout-pools`의 `is fast enough`)가 실패할 수 있다. 그 파일만 따로 다시 돌려 본다.
