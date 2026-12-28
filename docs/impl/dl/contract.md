# 딥러닝 실험: 공통 규칙 (2026-12-28)

계획은 [deep-learning-plan.md](../../deep-learning-plan.md). 이 문서는 구현 에이전트 A(학습)와 B(비교)가 함께 지키는 약속이다. 형식을 바꿔야 하면 멈추고 메인 세션에 묻는다.

## 1. 데이터

- `ml/fetch.py`가 ListenBrainz 공개 자료(CC0, 2026-12-15)의 조각 4개를 `ml/data/raw/0.parquet`~`3.parquet`로 받는다. **더 받지 않는다**(사용자가 허락한 한도 2GB). `.part`는 받는 중인 파일이다.
- 조각마다 **한 사람의 기록 전체**가 사용자, 시각 순서로 있다. 열: `listened_at, created, user_id, recording_msid, artist_name, artist_credit_id, release_name, release_mbid, recording_name, recording_mbid, artist_credit_mbids`.
- 태그, 나라, 연도는 샘플 묶음 `/private/tmp/claude-501/s/665314599928/scratchpad/lb/dl/*.tar.zst`에서 꺼낸다(`lbdump/spark/recording_tag.parquet`, `artist_tag.parquet`, `artist_country_code.parquet`, `lbdump/metadata/recordings_cache.jsonl` 등). `mlhd_*` 파일은 비상업 조건이 다른 자료라 쓰지 않는다.
- 원래 사용자 번호는 어떤 결과 파일에도 쓰지 않는다. 0부터 새 번호를 붙인다. TUNE 사용자의 기록은 쓰지 않는다.
- `ml/data/`, `ml/runs/`는 git에 올리지 않는다.

## 2. 나누기 (미래가 새지 않게)

- 기준 시각은 둘: `T_VAL`, `T_TEST`. 제안: 2026-06-01, 2026-09-01. 자료를 보고 A가 정하고 `meta.json`에 적는다.
- **학습(노래 벡터, 함께 들은 목록, 인기, 청취 수)은 모두 `T_VAL` 전의 기록만** 쓴다.
- 문제(case) 하나 = 한 사람. `history`: 기준 시각 전에 들은 곡 중 어휘에 있는 마지막 100번(이어진 반복은 하나로). `targets`: 기준 시각부터 90일 동안 **처음 들은** 곡(어휘에 있는 것). 처음 들음 = 받은 기록 전체에서 기준 시각 전에 들은 적이 없음.
- `val` 문제는 `T_VAL`, `test` 문제는 `T_TEST`를 기준으로 하고 **사람이 겹치지 않는다.** 조절 값은 `val`로만 정한다. `test`는 조절 값을 정한 뒤 한 번만 잰다.
- 이전 90일 안에 기록이 있고, `history` 20번 이상, `targets` 5곡 이상인 사람만. 각각 최대 2,000명(무작위, 고정 시작값).

## 3. A가 만드는 파일 (`ml/data/out/`, UTF-8, 한 줄에 JSON 하나)

| 파일 | 한 줄 |
|---|---|
| `songs.jsonl` | `{id, title, artist, artists:[{id,name}], tags:[{name,count}], region:'KR'\|'OTHER', releaseDate:string\|null, listens, users}` (id 오름차순. listens, users는 학습 기간의 값) |
| `lists.jsonl` | `{id, similar:[[otherId, score], ...]}` 점수 큰 순서 최대 100개. ListenBrainz의 유사곡 방식(세션 안에서 함께 들은 사람 수, 한 사람의 기여 상한 5)을 따른다 |
| `cases.jsonl` | `{case, split:'val'\|'test', history:[id], targets:[id], kr:boolean}` (kr: targets의 절반 이상이 한국 노래) |
| `vectors-<이름>-s<시작값>.f32` | 길이 1로 맞춘 float32 (little endian), `songs.jsonl` 순서, 행마다 `dim`개. 못 배운 노래는 전부 0 |
| `vectors-<이름>-s<시작값>.json` | `{dim, count, name, seed, settings}` |
| `meta.json` | 기준 시각, 단계마다 남은 수, 한국 노래 수, TUNE 카탈로그와 겹치는 수 |

- 어휘: 학습 기간에 서로 다른 사람 5명 이상이 들은 노래, 최대 60,000곡. 한국 노래는 3명 이상.
- region KR: 가수의 나라가 KR이거나 제목/가수 이름에 한글이 있음.
- id는 MusicBrainz recording id (소문자 UUID).

## 4. 섞는 방법 (B가 `src/core`에 더한다)

- `Dataset.learned?: { pairs: CoListen[]; share: number }`. pairs의 score는 0..1(두 벡터의 코사인, 0보다 작으면 0), source < target.
- 선의 세기: `w = (1 - share) * 지금의 w + share * learned`. 배운 값이 없는 쌍은 지금의 w 그대로. 한 곡마다 learned가 가장 큰 5곡도 선 후보에 넣는다. `Link.learned?: number`에 값을 남긴다(까닭 표시용).
- `learned`가 없으면 결과가 **지금과 완전히 같다**(테스트로 확인).
- 화면, 서버, 배포 파일은 이번에 고치지 않는다. 기준(계획 5.5)을 넘은 뒤에 한다.

## 5. 비교 (B, `ml/eval/`)

- 후보는 모든 방식이 같다: 실제 서버 코드(`server/pool.ts`)로 만든 노래 모음(최대 150곡). 비교용 새 DB(`ml/data/eval.db`)에 A의 songs와 lists만 넣는다. **`.data/catalog.db`는 쓰지 않는다**(미래의 기록이 들어 있다). 외부 요청은 0번이어야 한다.
- 취향 답은 없으므로 `NO_TASTE`. 방식: ① 인기순 ② 옛 공식 ③ 지금 공식(기본값) ③' 지금 공식(val로 맞춘 값) ④ 벡터만(기록 벡터의 가중 평균과 코사인) ⑤ 섞은 것(share와 조절 값을 val로). ③'와 ⑤는 **같은 수의 조합**을 시험한다.
- 숫자: Recall@5, NDCG@5(정답 = targets, 이상적인 순위는 min(5, targets 수)), 후보에 정답이 든 비율(천장), 가수 수, 추천끼리의 태그 유사도, 인기 쏠림(추천곡 listens의 중앙값), 추천된 서로 다른 곡 수, 한 번 계산 시간.
- 나눠 보기: 전체, 한국 노래(kr), history를 마지막 3번/10번으로 자른 것.
- ⑤ − ③'의 차이는 같은 사람끼리 짝지어 부트스트랩(1,000번)으로 95% 구간을 낸다. 시작값 3개의 평균과 폭을 함께 적는다.
- 결과: `ml/runs/<이름>.json`과 표 하나(`docs/impl/dl/results.md`).

## 6. 함께 지킬 것

- git 쓰기 금지(읽기만). 새 라이브러리 설치 금지: Python 3.14에 torch, numpy, scipy, pandas, pyarrow가 있다. TypeScript는 Node 24로 바로 실행한다.
- 메모리 16GB: 한 번에 6GB를 넘기지 않는다. 필요한 열만 나눠 읽는다. 오래 걸리는 일은 뒤에서 돌리고 진행 줄을 남긴다. 측정 스크립트는 1분 안팎으로 작게 시작한다.
- 포트 5173 서버와 `.data/`는 건드리지 않는다. 내가 만들지 않은 파일은 지우지 않는다.
- 코드 설명은 이 저장소처럼 짧은 영어 주석. 결과가 나쁘면 나쁜 대로 적는다. 기준을 넘기려고 규칙이나 test를 바꾸지 않는다.

## 7. 고친 약속 (2026-12-28, test를 재기 전)

- **이미 들은 곡은 후보에서 뺀다.** 정답은 "처음 들은 곡"인데 `history`는 마지막 100번뿐이라, 예전에 들은 곡을 추천하면 언제나 틀린 것이 되었다. A가 `ml/data/work/heard.jsonl`(`{case, heard:[id]}`, 기준 시각 전에 들은 어휘 안의 모든 곡)을 만든다. B는 `heard`에서 `history`를 뺀 것을 노래 모음 요청의 `removed`로 준다. 모든 방식에 똑같이 적용한다. 추천 계산의 `Feedback`으로는 주지 않는다(취향 계산이 달라진다).
- 빼지 않았을 때의 숫자도 `val`에서만 한 번 적어 둔다.
- 사람이 예상보다 적다(val 약 300명, test 약 350명). 한국 노래는 `kr`(정답의 절반 이상) 말고 `krAny`(정답에 한국 노래가 1곡 이상)로도 나눠 보고, 나눈 표마다 사람 수를 적는다. **30명보다 적은 묶음은 "판단할 수 없음"으로 적는다.**
