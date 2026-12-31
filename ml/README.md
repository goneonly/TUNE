# 노래 벡터 학습 (ml/)

여러 사람의 들은 기록으로 "비슷한 노래"를 배운다. 규칙은 [contract.md](../docs/impl/dl/contract.md)에 있다.
앱은 이 폴더 대신 여기서 만든 `server/data/taste-model.bin`을 읽는다([앱에 넣기](../docs/impl/dl/in-app.md)). 받은 자료와 결과(`ml/data/`)는 git에 올리지 않는다.

## 준비물

- Python 3.14 이상과 torch, numpy, scipy, pandas, pyarrow
- 디스크 약 3GB, 메모리 약 6GB
- 샘플 묶음 `listenbrainz-sample-dump-20250610-094311.tar.zst` (235MB, 태그와 나라와 연도). 처음 한 번만 쓰고, 필요한 것은 `ml/data/sample/info.json`에 남는다.

## 순서

`tune` 폴더에서 차례로 실행한다. 시간은 M 시리즈 Mac(16GB)에서 잰 것이다.

| 순서 | 명령 | 하는 일 | 시간 |
|---|---|---|---|
| 1 | `python3 ml/fetch.py` | 기록 조각 4개를 받는다 (약 1.6GB) | 약 15분 |
| 2 | `python3 ml/prepare.py --sample <샘플 묶음 경로>` | 노래, 함께 들은 목록, 문제를 만든다. 두 번째부터는 `--sample`이 필요 없다 | 약 2분 |
| 3 | `python3 ml/check.py --data-only` | 만든 자료가 규칙에 맞는지 본다 | 약 20초 |
| 4 | `python3 ml/train.py --quick` | 짧게 시험해 본다 | 약 1분 |
| 5 | `python3 ml/train.py --seeds 1 2 3` | 정한 설정으로 세 번 학습한다 | 약 13분 |
| 6 | `python3 ml/check.py` | 벡터까지 모두 확인하고 가까운 노래를 보여 준다 | 1분 안 |
| 7 | `node ml/export.ts` | 앱이 읽는 모델 파일을 만든다 | 몇 초 |
| 8 | `python3 ml/ranking_cases.py` | 조각 4~7의 사람으로 5곡 고르기를 배울 문제를 만든다 | 약 25초 |
| 9 | `node ml/eval/rank.ts --cases=ml/data/ranking --split=train --world=live --out=train-live` | 노래마다 신호를 뽑는다. val은 `--cases=ml/data --split=val --out=val-live` | 약 1분 |
| 10 | `python3 ml/rank.py cv`, `check`, `export linear 0.01 2` | 비교하고, 앱이 읽는 `server/data/ranking.json`을 만든다 | 약 1분 |

지금 앱의 모델은 조각 0~7로 배웠다([korean.md](../docs/impl/dl/korean.md)). 위의 2, 5, 7번 대신 다음을 실행한다. 결과는 `ml/data/kr/`에 생긴다.

```
python3 ml/fetch.py 12
python3 ml/korean.py 0 8
python3 ml/prepare.py --pieces 8 --out ml/data/kr/out --korean ml/data/korean/artists-0-8.json --also ml/data/out/songs.jsonl --min-korean 5
python3 ml/train.py --out ml/data/kr/out --seeds 1
node ml/export.ts --data=ml/data/kr
```

마지막 비교는 `ml/ranking_cases.py --data ml/data/kr --pieces 8 12 --folder final`로 문제를 만들고, `node ml/eval/run.ts db --data=ml/data/kr` 뒤에 `node ml/eval/versions.ts`로 한다(파일 첫머리에 쓰는 법).

설정을 다시 고르려면 `python3 ml/train.py --search`(약 25분)를 실행하고, 가장 좋은 값을 `train.py`의 `CHOSEN`에 적는다. `val` 문제만 쓴다. `test`는 보지 않는다.

후보 찾기 비교(`eval/candidates.ts`)와 새 사람 고르기(`newcomers.py`, 조각 4개 1.75GB 더 필요)는 [candidates.md](../docs/impl/dl/candidates.md)에 있다.

## 폴더

- `ml/data/raw/` 받은 조각
- `ml/data/out/` 비교에 쓰는 결과. `READY-data`, `READY-vectors`는 다 만들었다는 표시다
- `ml/data/work/` 학습과 확인에 쓰는 중간 파일. `heard.jsonl`은 문제마다 기준 시각 전에 들은 모든 곡이다

## 미래가 새지 않게

- 노래 고르기, 청취 수, 함께 들은 목록, 벡터는 모두 `T_VAL`(2026-06-01) 전의 기록만 쓴다.
- `val`과 `test`에 같은 사람이 없다.
- `check.py`가 처음 받은 조각으로 돌아가 문제를 다시 만들어 비교한다.

## 세션 규칙

한 노래가 끝나고 300초 넘게 조용하면 새 세션이다. 노래 길이를 모르면 180초로 본다. 30초 넘게 일찍 넘긴 노래는 뺀다. ListenBrainz의 유사곡 계산과 같은 규칙이고 목록과 학습이 함께 쓴다. 다른 점: 길이를 모르는 노래는 30초 안에 넘겼을 때만 넘긴 것으로 본다. 목록의 점수 기준은 5보다 큰 것(두 사람 이상)이다. 원래는 15지만 사람 수가 훨씬 적어 낮췄다.

## 알아 둘 점

- 사람이 적다(기록이 있는 사람 약 1,800명). 문제는 val 250개, test 362개다.
- 태그가 있는 노래는 절반이다. 샘플 묶음에 가수가 5,549명만 있기 때문이다.
- 한국 노래(2,084곡)는 적게 세었다. 나라를 모르는 가수의 영어 제목 노래는 `OTHER`로 남는다(예: aespa, NewJeans의 많은 노래).

## 한국 가수의 인기곡 파일

검색에서 바로 보여 주는 `server/data/famous.json`을 다시 만든다(설계 문서 32, 33장). 받아 둔 조각이 있어야 하고, `node` 명령은 ListenBrainz와 MusicBrainz에 묻는다. 끊겨도 이어서 한다.

```bash
python3 ml/famous.py 0 12
node scripts/collect-famous.ts artists
python3 ml/famous.py 0 12
node scripts/collect-famous.ts 60
```

마지막 명령의 `60`은 이번에 MusicBrainz에서 노래를 채울 한국 가수의 수다. 다시 실행하면 남은 가수를 이어서 한다. 뒤에 가수 id를 쉼표로 이어 쓰면 그 가수부터 한다.
