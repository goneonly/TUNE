# A. 기록 파일 가져오기

`음악 플랫폼 연동` 창에서 각 서비스에서 내려받은 기록 파일을 골라 가져온다.

## 읽을 수 있는 파일 (공개된 가져오기 코드로 확인, 2026-12-28. 실제 파일로는 확인하지 못함)

| 서비스 | 파일 | 쓰는 값 | 빼는 것 |
|---|---|---|---|
| Spotify 전체 기록 | `Streaming_History_Audio_*.json`, 옛 이름 `endsong_*.json` | `ts`(UTC), `master_metadata_track_name`, `master_metadata_album_artist_name` | `spotify_track_uri`가 `spotify:track:`이 아닌 것(팟캐스트), `incognito_mode`, 30초 미만(`ms_played`) |
| Spotify 계정 자료(최근 1년) | `StreamingHistory_music_*.json`, `StreamingHistory*.json` | `endTime`(`YYYY-MM-DD HH:mm`, UTC), `trackName`, `artistName` | 30초 미만(`msPlayed`), `podcast`가 이름에 든 파일 |
| YouTube Music (Google Takeout) | `watch-history.json`(이름이 번역될 수 있음: `시청 기록.json`) | `time`, `title`에서 앞뒤 말(`Watched `, `을(를) 시청했습니다.`, ` 시청함`)을 뺀 것, `subtitles[0].name`에서 ` - Topic`을 뺀 것 | `header`가 `YouTube Music`이 아니고 `titleUrl`이 `music.youtube.com`도 아닌 것, 가수가 없는 것 |
| 〃 HTML | `watch-history.html` | 읽지 않는다. 형식을 JSON으로 골라 다시 받으라고 알린다 | |
| Apple Music | `Apple Music Play Activity.csv` | `Song Name`, `Artist Name`(옛 파일) 또는 `Container Artist Name`, `Event End Timestamp`·`Event Start Timestamp`·`Event Timestamp`, `Play Duration Milliseconds`, `Event Type`이 `PLAY_END`(있을 때) | 30초 미만, 영상. 요즘 파일에는 가수가 거의 없다: 같은 묶음의 `Apple Music - Track Play History.csv`(`Track Name` = `가수 - 제목`)와 `Apple Music - Play History Daily Tracks.csv`(`Track Description`)로 채우고, 한 제목에 가수가 둘이면 채우지 않는다. 못 채운 것은 수만 알린다 |
| ListenBrainz | 내보내기 zip 안의 `*.jsonl` | `listened_at`(초), `track_metadata.track_name`·`artist_name`, `mbid_mapping.recording_mbid`(있으면) | |

- zip은 그대로 올릴 수 있다(Apple은 zip 안에 zip이 있다). 여러 파일을 한 번에 고를 수 있다. 풀기는 브라우저의 `DecompressionStream('deflate-raw')`로 직접 한다.
- Last.fm(약관), 멜론·지니·FLO·벅스(내보내기 없음), Deezer는 지금처럼 `준비 중`.

- 종류는 내용(첫 64KB의 항목 이름)으로 먼저 알아보고, YouTube처럼 내용만으로 애매할 때만 이름을 본다. 글자는 UTF-8(BOM 있든 없든)과 UTF-16을 읽는다.
- `src/ui/history-file.ts`가 128KB씩, 12ms마다 쉬면서 읽는다. JSON은 객체 하나씩, CSV는 줄 하나씩만 메모리에 둔다. 워커는 쓰지 않는다. 100MB(180,000번) 합성 파일이 이 컴퓨터의 내장 브라우저에서 0.6초, 가장 길게 막힌 시간 28ms.
- 한도: 푼 크기 모두 합쳐 1GB, zip 안의 zip은 300MB, 겹친 zip 3단계, zip 하나에 파일 10,000개. zip이 적어 둔 크기를 믿지 않고 실제로 나온 양을 센다. zip64, 데이터 디스크립터, 저장·압축 항목을 읽는다. 암호 zip은 알리고 끝낸다.
- 두 파일에 있는 같은 노래의 같은 분 기록은 한 번으로 센다(Spotify의 두 종류는 하나는 초까지, 하나는 분까지 적는다).
- 파일이 중간에 끊겼으면 그 파일은 쓰지 않는다(반만 읽으면 오래된 기록이 최근 것으로 보인다). 다른 파일이 멀쩡하면 그것만 쓰고 `파일 N개는 읽지 못했어요.`를 붙인다.

## 개인정보 (가장 중요)

- **파일은 브라우저 안에서만 읽는다.** 이런 파일에는 IP 주소, 기기, 위치도 있다. 필요한 열만 꺼내고 나머지는 저장하지도 보내지도 않는다. 파일 이름도 저장하지 않는다.
- 서버로 보내는 것은 **최근에 들은 순서의 서로 다른 노래 최대 300곡의 제목과 가수**뿐이다. 들은 시각과 횟수는 보내지 않는다. 찾은 노래의 id는 그 뒤 추천을 받을 때 여기서 누른 노래처럼 들은 순서대로 TUNE 서버로 간다(화면에도 적는다). 서버는 이 목록을 저장하거나 로그에 남기지 않고, 이름 찾기에 ListenBrainz(labs)를 쓴다. 화면에 그렇게 적는다.
- 저장은 지금의 `link`와 같은 자리에 노래 id와 시각(최근 100번), 그리고 곡 수와 서비스 종류만: `{platform:'file', user:'', services, nameless, listens, …}`. 이 앱의 전 버전은 `platform`이 `listenbrainz`가 아니면 연결이 없는 것으로 읽으므로 문제없다.

## 서버

- `POST /api/connect/file/match`, 본문 `{tracks:[{title,artist,mbid?}]}`(1~300곡, 이름마다 200자, 본문 400KB) → `{ids:(string|null)[], songs:SongBrief[], degraded:boolean}`(같은 순서). 다른 항목이 있으면 400. `connect.ts`의 `resolveTracks`를 ListenBrainz 가져오기와 함께 쓴다(저장된 노래 → labs 50곡씩, 30초 한도). 파일은 300곡 모두 묻는다(최대 6번).
- 요청 수 제한은 가져오기와 같은 `connect`(1분에 10번). 동시에 하는 수는 ListenBrainz 가져오기의 `running`과 따로 센다: 모두 합쳐 6개, 한 주소에서 3개. 넘으면 `지금 기록을 가져오는 사람이 많아요.` 취소하면 바로 자리가 난다. 저장된 노래에서 찾기는 25ms마다 쉬어 다른 요청을 막지 않는다.

## 화면

- **묻는 때:** 파일을 먼저 읽고, 가져올 것이 있을 때만 무엇이 무엇으로 바뀌는지 묻는다(`Spotify 기록 28곡을 YouTube Music 기록으로 바꿀까요?`). 노래 이름은 `바꾸기`를 누른 뒤에 보낸다. 읽지 못했거나 찾지 못하면 있던 기록이 그대로라고 붙인다(`전에 가져온 기록은 그대로예요.`). 직접 들은 기록은 늘 그대로다.
- **창을 닫아도 가져오기는 이어진다.** 닫으면 알림으로 이어진다고 알리고, 끝나거나 실패하면 결과를 앱 알림으로 알린다. 멈추는 것은 `취소`와 프로필 삭제뿐이다. 하나가 도는 동안 다른 가져오기는 시작되지 않고, 타일을 누르면 진행 상황과 `취소`로 간다. 다시 열면 진행 상황이 보인다. 닫힌 사이에 물을 것이 생기면 알림의 `확인하기`로 창을 연다(다른 알림에 가려졌다가도 다시 나온다, `offers.ts`의 `lasts`).
- 서비스마다 내려받는 방법을 짧게 적고 공식 페이지 주소를 링크로 둔다. Spotify 전체 기록은 받기까지 오래 걸릴 수 있다.
- 결과: `들은 기록 100번(서로 다른 노래 28곡)을 가져왔어요. 2곡은 찾지 못했어요.` 찾지 못한 노래는 닫힌 목록(`찾지 못한 노래 2곡 보기`, 제목 – 가수)으로 볼 수 있다. 저장하지 않고, 결과를 본 뒤 창을 닫으면 지운다. 가수를 모르는 노래가 있으면 `가수 이름이 없는 K곡은 뺐어요.` 수는 가져온 100번이 걸친 기간 안에서만 센다. 틀린 파일, 빈 파일, 깨진 파일, 너무 큰 파일, HTML, 암호 zip, 가수 없는 Apple 파일마다 무엇을 하면 되는지 알린다(`FILE_MESSAGES`). 취소할 수 있다.
- 노래 찾기가 실패하면 읽은 것을 메모리에만 들고 있다가(결과를 본 뒤 창을 닫으면 지운다) `다시 시도`로 이어 한다. 한 곡도 찾지 못하면 있던 기록을 바꾸지 않는다.
- 타일은 넷(ListenBrainz, Apple Music, Spotify, YouTube Music)이 켜져 있고 칸은 한 번에 하나만 열린다. 파일 칸은 하나를 함께 쓰고 안내만 바뀐다. 버튼으로 고르거나 창에 끌어다 놓는다. 이름을 바꾼 파일도 고를 수 있게 종류를 제한하지 않는다.
- 서비스를 열면 초점은 그 칸의 제목으로 간다. Tab은 공식 페이지 링크, `파일 고르기` 순서다. `닫기`는 스크롤해도 창 아래에 늘 보인다.
- ListenBrainz 이름으로 가져올 때도 파일 기록이 있으면, 기록을 받은 뒤 바꿀지 묻는다. `다시 가져오기`는 전처럼 묻지 않는다.
- `기록 지우기`는 파일 연동을 없앤다(다시 가져올 곳이 없으므로). `되돌리기`로 돌아온다.
- 리캡: 파일로 가져온 때는 ListenBrainz의 리캡이 아니라 이 앱의 기록으로 만든다.

## 확인하지 못한 것

- 실제로 내려받은 파일로는 시험하지 못했다. 합성 파일만 썼다. 특히 Apple의 열 이름과 zip 안의 zip, Takeout의 다른 언어 문구(`Watched`, 한국어 두 가지만 뗀다).
- 각 서비스의 안내 문구와 걸리는 날짜는 화면을 보고 확인한 것이 아니다.
