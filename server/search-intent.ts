// Names of artists as people type them, and what a query says about a song: is it the title, the artist, or both
// (docs/impl/v2/4-search-intent.md)? The decision itself is in src/core/intent.ts.
import { mainArtist, plain, plainTitle } from '../scripts/select.mjs';
import { KOREAN_NAMES } from '../src/core/index.ts';
import type { Evidence } from '../src/core/index.ts';
import type { Db, SongRow } from './db.ts';
import { isVariantSong, isVariantTitle } from './variants.ts';

/**
 * More Korean names, short names and names without accents, for search only: name in the data source -> what people type. Unlike KOREAN_NAMES they are
 * not part of the stored search text, so this list can grow without rebuilding the store.
 */
const MORE_NAMES: Record<string, string[]> = {
  BTS: ['방탄'], BLACKPINK: ['블핑'], 'Stray Kids': ['스트레이 키즈', '스키즈'], SEVENTEEN: ['세븐틴'], EXO: ['엑소'], BIGBANG: ['빅뱅'], '2NE1': ['투애니원'],
  PSY: ['싸이'], ZICO: ['지코'], AKMU: ['악동뮤지션', '악뮤'], DAY6: ['데이식스'], '10cm': ['십센치'], 'Zion.T': ['자이언티'], Crush: ['크러쉬'], 'Epik High': ['에픽하이'], 'Dynamic Duo': ['다이나믹 듀오', '다듀'], Beenzino: ['빈지노'], hyukoh: ['혁오'], STAYC: ['스테이씨'],
  NMIXX: ['엔믹스'], GFRIEND: ['여자친구'], 'OH MY GIRL': ['오마이걸'], Apink: ['에이핑크'], "Girls' Generation": ['소녀시대'], 'NCT DREAM': ['엔시티 드림'],
  Heize: ['헤이즈'], MeloMance: ['멜로망스'], BOL4: ['볼빨간사춘기'], TXT: ['투모로우바이투게더'], 'G-DRAGON': ['지드래곤'], ROSÉ: ['로제'], JENNIE: ['제니'],
  TAEYANG: ['태양'], Yiruma: ['이루마'], BoA: ['보아'], 'Brown Eyed Girls': ['브라운아이드걸스', '브아걸'], 'Wonder Girls': ['원더걸스'], 'SUPER JUNIOR': ['슈퍼주니어'], '4minute': ['포미닛'], 'miss A': ['미쓰에이'], '2PM': ['투피엠'], '2AM': ['투에이엠'],
  'f(x)': ['에프엑스'], ILLIT: ['아일릿'], MBLAQ: ['엠블랙'], KARA: ['카라'], 'FIFTY FIFTY': ['피프티피프티'], 'Jung Kook': ['정국'], AFTERSCHOOL: ['애프터스쿨'], 'T‐ARA': ['티아라'], LISA: ['리사'], '東方神起': ['동방신기'], Tohoshinki: ['동방신기'], 'TVXQ!': ['동방신기'], "NU'EST": ['뉴이스트'],
  'Block B': ['블락비'], Jimin: ['지민'], SS501: ['더블에스오공일'], BEAST: ['비스트'], 'TEEN TOP': ['틴탑'], B1A4: ['비원에이포'], CL: ['씨엘'], SE7EN: ['세븐'], 'Agust D': ['어거스트디'], NAYEON: ['나연'], 'Orange Caramel': ['오렌지캬라멜'],
  'Clazziquai Project': ['클래지콰이'], JISOO: ['지수'], 'j-hope': ['제이홉'], SISTAR: ['씨스타'], iKON: ['아이콘'], 'Hwa Sa': ['화사'], "Girl's Day": ['걸스데이'], YENA: ['최예나'], 'LEE HI': ['이하이'], MOMOLAND: ['모모랜드'],
  'KISS OF LIFE': ['키스오브라이프', '키오프'], 'TOMORROW X TOGETHER': ['투모로우바이투게더', '투바투'], Ailee: ['에일리'], AOA: ['에이오에이'], INFINITE: ['인피니트'], BIBI: ['비비'], LOONA: ['이달의 소녀'], 'IZ*ONE': ['아이즈원'], EXID: ['이엑스아이디'],
  DAVICHI: ['다비치'], SOMI: ['전소미'], 'JEON SOMI': ['전소미'], VIXX: ['빅스'], ATEEZ: ['에이티즈'], 'Brave Girls': ['브레이브걸스'], WINNER: ['위너'], tripleS: ['트리플에스'], Jessi: ['제시'], 'DJ DOC': ['디제이디오씨'], 'Wanna One': ['워너원'], 'Trouble Maker': ['트러블메이커'],
  GOT7: ['갓세븐'], 'I.O.I': ['아이오아이'], CNBLUE: ['씨엔블루'], 'JO YURI': ['조유리'], 'Jay Park': ['박재범'], Hyolyn: ['효린'], 'MONSTA X': ['몬스타엑스'], BAEKHYUN: ['백현'], 'Fly to the Sky': ['플라이투더스카이'], 'Drunken Tiger': ['드렁큰타이거'],
  Primary: ['프라이머리'], 'Lee Seung Gi': ['이승기'], BewhY: ['비와이'], 'K.will': ['케이윌'], Gummy: ['거미'], LOCO: ['로꼬'], 'Sam Kim': ['샘김'], Outsider: ['아웃사이더'], 'Lee So-ra': ['이소라'], TREASURE: ['트레저'], 'San Ul Lim': ['산울림'],
  BOYNEXTDOOR: ['보이넥스트도어', '보넥도'], 'KANG DANIEL': ['강다니엘'], 'Yerin Baek': ['백예린'], 'CRAYON POP': ['크레용팝'], Lovelyz: ['러블리즈'], PENTAGON: ['펜타곤'], 'SG Wannabe': ['SG워너비', '에스지워너비'], 'SE SO NEON': ['새소년'], TWS: ['투어스'],
  'THE BOYZ': ['더보이즈'], 'MC Sniper': ['MC스나이퍼', '엠씨스나이퍼'], OOHYO: ['우효'], Peppertones: ['페퍼톤스'], 'Lim Kim': ['김예림', '림킴'], Soyou: ['소유'], BTOB: ['비투비'], 'Cherry Filter': ['체리필터'], '4MEN': ['포맨'], 'Brown Eyes': ['브라운아이즈'],
  'Epitone Project': ['에피톤 프로젝트'], 'John Park': ['존박'], 'Fin.K.L': ['핑클'], KIMSEJEONG: ['김세정'], 'Tiger JK': ['타이거JK'], Suzy: ['수지'], SeeYa: ['씨야'], 'YOON MIRAE': ['윤미래'], 'J Rabbit': ['제이래빗'], LEENALCHI: ['이날치'],
  'G.O.D': ['지오디'], 'Big Mama': ['빅마마'], '015B': ['공일오비'], 'San E': ['산이'], Deux: ['듀스'], 'N.Flying': ['엔플라잉'], 'Brown Eyed Soul': ['브라운아이드소울'], 'Deli Spice': ['델리스파이스'], 'Kwon Jin Ah': ['권진아'], 'Monday Kiz': ['먼데이키즈'],
  'Mad Clown': ['매드클라운'], 'Car, the Garden': ['카더가든'], Guckkasten: ['국카스텐'], 'Lee Sun Hee': ['이선희'], 'The Quiett': ['더콰이엇'], FTISLAND: ['FT아일랜드', '에프티아일랜드'], YB: ['윤도현밴드'], 'Urban Zakapa': ['어반자카파'], Yozoh: ['요조'], CHEEZE: ['치즈'],
  'Paul Kim': ['폴킴'], 'Lim Young Woong': ['임영웅'], 'Lucid Fall': ['루시드폴'], 'Busker Busker': ['버스커 버스커'], 'Standing Egg': ['스탠딩에그'], '1415': ['일사일오'],
  'Roy Kim': ['로이킴'], Secret: ['시크릿'], JYJ: ['제이와이제이'], 'XIAH junsu': ['시아준수', '김준수'], RM: ['알엠'], Tablo: ['타블로'], 'NCT 127': ['엔시티 127'], Jewelry: ['쥬얼리'], Loveholic: ['러브홀릭'], 'Stella Jang': ['스텔라장'],
  '1TYM': ['원타임'], 'LEE SUHYUN': ['이수현'], WENDY: ['웬디'], 'Shin Joong Hyun': ['신중현'], 'Roller Coaster': ['롤러코스터'], Casker: ['캐스커'], JONGHYUN: ['종현'], 'H.O.T.': ['에이치오티'], Jinusean: ['지누션'], 'Baby V.O.X': ['베이비복스'], ASTRO: ['아스트로'],
  ONEW: ['온유'], 'Moon Byul': ['문별'], 'Whee In': ['휘인'], MINO: ['송민호'], TURBO: ['터보'], 'Simon Dominic': ['사이먼 도미닉', '쌈디'], 'E SENS': ['이센스'], 'Verbal Jint': ['버벌진트'], 'Crying Nut': ['크라잉넛'], 'No Brain': ['노브레인'], Thornapple: ['쏜애플'],
  Jukjae: ['적재'], Sohyang: ['소향'], 'M.C The Max': ['엠씨더맥스'], "Roo'Ra": ['룰라'], 'Seo In Guk': ['서인국'], 'JEONG EUN JI': ['정은지'], MINZY: ['공민지'], Forestella: ['포레스텔라'], 'HONG JIN YOUNG': ['홍진영'], 'Kim Wan-sun': ['김완선'],
  'PARK JI HOON': ['박지훈'], 'HA SUNG WOON': ['하성운'], 'Kim Jae Hwan': ['김재환'], LEECHANGSUB: ['이창섭'], 'Jung Yong-hwa': ['정용화'], 'LEE JUNHO': ['이준호'], 'Youngjee Lee': ['이영지'], Sunwoojunga: ['선우정아'], 'Sunny Hill': ['써니힐'], VIVIZ: ['비비지'],
  'The Beatles': ['비틀즈', '비틀스'], Radiohead: ['라디오헤드'], Coldplay: ['콜드플레이'], Adele: ['아델'], Nirvana: ['너바나'], Metallica: ['메탈리카'], Oasis: ['오아시스'],
  'Taylor Swift': ['테일러 스위프트'], 'Bruno Mars': ['브루노 마스'], 'Justin Bieber': ['저스틴 비버'], 'Ed Sheeran': ['에드 시런'], 'Billie Eilish': ['빌리 아일리시'],
  'Ariana Grande': ['아리아나 그란데'], 'Michael Jackson': ['마이클 잭슨'], 'Maroon 5': ['마룬 파이브'], 'Dua Lipa': ['두아 리파'], 'The Weeknd': ['위켄드', '더 위켄드'],
  'The Killers': ['킬러스', '더 킬러스'], 'Red Hot Chili Peppers': ['레드 핫 칠리 페퍼스'], Muse: ['뮤즈'], 'Massive Attack': ['매시브 어택'], 'Led Zeppelin': ['레드 제플린'], 'Daft Punk': ['다프트 펑크'], 'Arctic Monkeys': ['악틱 몽키즈'],
  'Foo Fighters': ['푸 파이터스'], 'Pink Floyd': ['핑크 플로이드'], 'Joy Division': ['조이 디비전'], 'Guns N’ Roses': ['건즈 앤 로지스'], Gorillaz: ['고릴라즈'], 'Linkin Park': ['린킨 파크'], 'Black Sabbath': ['블랙 사바스'], 'The Rolling Stones': ['롤링 스톤스', '롤링 스톤즈'],
  'Lady Gaga': ['레이디 가가'], 'The Strokes': ['스트록스'], 'Lana Del Rey': ['라나 델 레이'], 'Amy Winehouse': ['에이미 와인하우스'], 'Green Day': ['그린데이'], 'Johnny Cash': ['조니 캐시'], 'Bob Dylan': ['밥 딜런'], 'The Smashing Pumpkins': ['스매싱 펌킨스'],
  'The Cranberries': ['크랜베리스'], 'Simon & Garfunkel': ['사이먼 앤 가펑클'], Evanescence: ['에반에센스'], 'David Bowie': ['데이비드 보위'], Portishead: ['포티쉐드'], 'Pearl Jam': ['펄 잼'], Eagles: ['이글스'], 'The Doors': ['도어즈'], 'Deep Purple': ['딥 퍼플'],
  'Katy Perry': ['케이티 페리'], 'Jason Mraz': ['제이슨 므라즈'], 'Bon Jovi': ['본 조비'], 'John Lennon': ['존 레논'], 'The Beach Boys': ['비치 보이스'], 'Jimi Hendrix': ['지미 헨드릭스'], 'Iron Maiden': ['아이언 메이든'], 'Kanye West': ['칸예 웨스트'],
  'Avril Lavigne': ['에이브릴 라빈'], 'Fall Out Boy': ['폴 아웃 보이'], Aerosmith: ['에어로스미스'], ABBA: ['아바'], 'My Chemical Romance': ['마이 케미컬 로맨스'], Eminem: ['에미넴'], 'Eric Clapton': ['에릭 클랩튼'], 'Stevie Wonder': ['스티비 원더'], Rihanna: ['리한나'],
  'Britney Spears': ['브리트니 스피어스'], 'Imagine Dragons': ['이매진 드래곤스'], 'Norah Jones': ['노라 존스'], 'Elton John': ['엘튼 존'], Madonna: ['마돈나'], 'Justin Timberlake': ['저스틴 팀버레이크'], 'Miles Davis': ['마일스 데이비스'], 'Billy Joel': ['빌리 조엘'],
  'John Mayer': ['존 메이어'], 'Elvis Presley': ['엘비스 프레슬리'], 'Tame Impala': ['테임 임팔라'], 'Nicki Minaj': ['니키 미나즈'], 'Bob Marley': ['밥 말리'], 'Kendrick Lamar': ['켄드릭 라마'], Drake: ['드레이크'], 'Frank Sinatra': ['프랭크 시나트라'],
  'Mariah Carey': ['머라이어 캐리'], 'Whitney Houston': ['휘트니 휴스턴'], 'Sam Smith': ['샘 스미스'], 'Post Malone': ['포스트 말론'], 'Olivia Rodrigo': ['올리비아 로드리고'], 'Harry Styles': ['해리 스타일스'], 'One Direction': ['원 디렉션'],
  'Charlie Puth': ['찰리 푸스'], 'Frank Ocean': ['프랭크 오션'],
  Cure: ['The Cure', '더 큐어'],
  // Artists from Japan and China: written in their own letters, in Latin ones, or both ways from song to song.
  米津玄師: ['요네즈 켄시', '요네즈 켄지', 'Kenshi Yonezu', 'Yonezu Kenshi'], 'Kenshi Yonezu': ['요네즈 켄시'], YOASOBI: ['요아소비'], Ado: ['아도'], あいみょん: ['아이묭', 'Aimyon'], Aimyon: ['아이묭'], 優里: ['유우리'],
  藤井風: ['후지이 카제', 'Fujii Kaze'], 'Fujii Kaze': ['후지이 카제'], 'back number': ['백넘버'], Official髭男dism: ['오피셜히게단디즘', '히게단', 'Official Hige Dandism'], 'King Gnu': ['킹누'], RADWIMPS: ['래드윔프스'], imase: ['이마세'],
  'ずっと真夜中でいいのに。': ['즛토마요', 'ZUTOMAYO'], ZUTOMAYO: ['즛토마요'], ヨルシカ: ['요루시카', 'Yorushika'], Yorushika: ['요루시카'], 宇多田ヒカル: ['우타다 히카루', 'Hikaru Utada', 'Utada Hikaru'], 'Hikaru Utada': ['우타다 히카루'],
  椎名林檎: ['시이나 링고', 'Sheena Ringo'], Aimer: ['에메'], 'X JAPAN': ['엑스재팬'], 'ONE OK ROCK': ['원오크락', '원 오크 록'], 'BUMP OF CHICKEN': ['범프 오브 치킨'], スピッツ: ['스피츠'], 久石譲: ['히사이시 조', 'Joe Hisaishi'], 'Joe Hisaishi': ['히사이시 조'],
  山下達郎: ['야마시타 타츠로', 'Tatsuro Yamashita'], 'Tatsuro Yamashita': ['야마시타 타츠로'], 竹内まりや: ['타케우치 마리야', 'Mariya Takeuchi'], 'Mariya Takeuchi': ['타케우치 마리야'], 松原みき: ['마츠바라 미키', 'Miki Matsubara'], 'Miki Matsubara': ['마츠바라 미키'],
  中島美嘉: ['나카시마 미카'], 安室奈美恵: ['아무로 나미에', 'Namie Amuro'], 浜崎あゆみ: ['하마사키 아유미', 'Ayumi Hamasaki'], Vaundy: ['바운디'], 'Mrs. GREEN APPLE': ['미세스 그린 애플'], 坂本龍一: ['류이치 사카모토', '사카모토 류이치'], 'Ryuichi Sakamoto': ['류이치 사카모토', '사카모토 류이치'],
  きゃりーぱみゅぱみゅ: ['캬리 파뮤파뮤', 'Kyary Pamyu Pamyu'], サカナクション: ['사카낙션', 'Sakanaction'], sakanaction: ['사카낙션'], DAOKO: ['다오코'], 'tuki.': ['츠키'], 'Creepy Nuts': ['크리피 너츠'], 'SEKAI NO OWARI': ['세카이노 오와리'], Nujabes: ['누자베스'],
  幾田りら: ['이쿠타 리라'], 青葉市子: ['아오바 이치코', 'Ichiko Aoba'], 'Ichiko Aoba': ['아오바 이치코'], 羊文学: ['히츠지분가쿠', 'Hitsujibungaku'], Hitsujibungaku: ['히츠지분가쿠'], milet: ['미레이'], 周杰倫: ['주걸륜', 'Jay Chou'], 王菲: ['왕페이', 'Faye Wong'],
  // Names that people type without the accents.
  Beyoncé: ['비욘세', 'Beyonce'], Björk: ['비요크', 'Bjork'], 'Sigur Rós': ['시규어 로스', 'Sigur Ros'], 'Céline Dion': ['셀린 디온', 'Celine Dion'], 'Michael Bublé': ['마이클 부블레', 'Michael Buble'], Måneskin: ['모네스킨', 'Maneskin'], ROSALÍA: ['로살리아', 'Rosalia'],
  Motörhead: ['Motorhead'], Röyksopp: ['Royksopp'], 'Mötley Crüe': ['Motley Crue'], 'José González': ['Jose Gonzalez'], 'José Feliciano': ['Jose Feliciano'], 'Ólafur Arnalds': ['Olafur Arnalds'], Tiësto: ['Tiesto'], 'Sinéad O’Connor': ["Sinead O'Connor"], 'The Marías': ['The Marias'],
};

/** Korean name (plain) -> name in the data source, and the other way round with every Korean name. */
export const KOREAN_TO_ENGLISH = new Map<string, string>();
export const ENGLISH_TO_KOREAN = new Map<string, string[]>();
/** Every name in the data source, plain, that one Korean name stands for: 동방신기 is 東方神起 and Tohoshinki. */
const ALL_ENGLISH = new Map<string, string[]>();
const learn = (english: string, names: string[]) => {
  const usable = names.map(plain).filter((name) => [...name].length >= 2);
  for (const name of usable) if (!KOREAN_TO_ENGLISH.has(name)) KOREAN_TO_ENGLISH.set(name, english);
  for (const name of usable) ALL_ENGLISH.set(name, [...(ALL_ENGLISH.get(name) ?? []), plain(english)]);
  ENGLISH_TO_KOREAN.set(plain(english), [...new Set([...(ENGLISH_TO_KOREAN.get(plain(english)) ?? []), ...usable])]);
};
for (const [english, korean] of Object.entries(KOREAN_NAMES)) {
  const parts = korean.split(' ');
  learn(english, [korean, ...(parts.length <= 2 ? parts : [])]);
}
for (const [english, names] of Object.entries(MORE_NAMES)) learn(english, names);

/**
 * Names in Hangul that come with the shipped songs (famous.ts). They say who the artist is when they are the whole query or stand beside a title, but
 * nobody chose them one by one and some are everyday words: so a query is not rewritten for them (KOREAN_TO_ENGLISH), and a name from the lists above stays.
 */
export function learnNames(name: string, names: readonly string[]): void {
  const own = plain(name);
  const usable = names.map(plain).filter((korean) => [...korean].length >= 2 && korean !== own && !KOREAN_TO_ENGLISH.has(korean));
  if (own === '' || usable.length === 0) return;
  for (const korean of usable) ALL_ENGLISH.set(korean, [...new Set([...(ALL_ENGLISH.get(korean) ?? []), own])]);
  ENGLISH_TO_KOREAN.set(own, [...new Set([...(ENGLISH_TO_KOREAN.get(own) ?? []), ...usable])]);
}

/**
 * Artists known by one letter, with their MusicBrainz id, because others have the same Latin name. The letter counts only when it
 * is the whole query: "비 오는 날" is not about Rain.
 */
export const ONE_LETTER: ReadonlyMap<string, { id: string; name: string }> = new Map([
  ['비', { id: 'bb305ccc-645b-43b7-a23e-b27e6b00e87f', name: 'RAIN' }], ['딘', { id: '2b983abf-ef53-483e-a5f0-356e745008bd', name: 'DEAN' }],
  ['넬', { id: 'e156615d-3ddd-4491-9584-4b9d971472c4', name: 'NELL' }], ['린', { id: '4c9a6b5d-a631-4c28-9c3c-67f4dd2f9845', name: 'Lyn' }],
  ['퀸', { id: '0383dadf-2a4e-4d10-a46a-e9e041da8eb3', name: 'Queen' }],
]);
for (const [letter, { name }] of ONE_LETTER) ENGLISH_TO_KOREAN.set(plain(name), [...(ENGLISH_TO_KOREAN.get(plain(name)) ?? []), letter]);

/** Songs that people write in Hangul but the data source only has in Latin letters: artist -> what is typed -> title. Only together with the artist. */
const LATIN_TITLES: Record<string, Record<string, string>> = { Beenzino: { 아쿠아맨: 'Aqua Man' } };

/** "빈지노 아쿠아맨" -> "Aqua Man Beenzino", in any order; every other query as it is. */
export function withLatinTitle(q: string): string {
  const whole = plain(q);
  for (const [artist, titles] of Object.entries(LATIN_TITLES)) {
    for (const [typed, title] of Object.entries(titles)) {
      if (namesOfCredit(artist).some((name) => whole === name + plain(typed) || whole === plain(typed) + name)) return `${title} ${artist}`;
    }
  }
  return q;
}

/** Everything an artist of this credit may be called, plain: the whole credit, its main artist, each artist in it, and their Korean names. */
export function namesOfCredit(credit: string): string[] {
  const parts = [credit, mainArtist(credit), ...credit.split(/\s(?:feat\.?|ft\.?|featuring|with|x|&|and)\s|[,;/&]/i)].map(plain);
  return [...new Set([...parts, ...parts.flatMap((part) => ENGLISH_TO_KOREAN.get(part) ?? [])])].filter((name) => name !== '');
}

/** The plain name of the artist that a query is, in the data source's spelling when it was typed in Korean. */
export const artistNameOf = (whole: string) => plain(KOREAN_TO_ENGLISH.get(whole) ?? whole);

/** Every plain name the artist of this query may have in the store: 혁오 is stored in Hangul, credited as "hyukoh". */
export const artistNamesOf = (whole: string) => {
  const korean = ENGLISH_TO_KOREAN.get(artistNameOf(whole)) ?? [];
  // TVXQ! is 동방신기, and that is 東方神起 as well.
  return [...new Set([whole, artistNameOf(whole), ...(ALL_ENGLISH.get(whole) ?? []), ...korean, ...korean.flatMap((name) => (KOREAN_TO_ENGLISH.has(name) ? ALL_ENGLISH.get(name) ?? [] : []))])];
};

/** A title with only a part of the artist's name on the other side of it: "blinding lights weeknd", "brubeck take five"; not "wonderwall acoustic". */
export function bothInPart(q: string, row: Pick<SongRow, 'title' | 'artist'>): boolean {
  const words = q.trim().split(/\s+/).map(plain).filter((word) => word !== '');
  const titles = [plain(row.title), plainTitle(row.title)].filter((title) => title !== '');
  const names = row.artist.split(/\s+/).map(plain);
  return words.some((_, i) => i > 0 && [[words.slice(0, i), words.slice(i)], [words.slice(i), words.slice(0, i)]].some(([title, rest]) =>
    titles.includes(title!.join('')) && rest!.every((word) => names.includes(word)) && rest!.some((word) => [...word].length >= 3)
    && !isVariantTitle(`song (${rest!.join(' ')})`)));
}

export type Reading = Record<keyof Evidence, 0 | 1>;

/** How one song fits the query (`whole`: plain text of it, without spaces, so that spaces never matter). */
export function readingOf(whole: string, row: Pick<SongRow, 'title' | 'artist'>): Reading {
  const titles = [plain(row.title), plainTitle(row.title)].filter((title) => title !== '');
  const names = namesOfCredit(row.artist);
  const song = titles.includes(whole);
  // Tohoshinki is credited as 東方神起 as well.
  const artist = names.some((name) => artistNamesOf(whole).includes(name));
  /** The artist's name at one end of the query, and the title (or, from two letters on, its beginning) is the rest. */
  const both = !song && !artist && names.some((name) => {
    if ([...name].length < 2) return false;
    const rests = [whole.startsWith(name) ? whole.slice(name.length) : '', whole.endsWith(name) ? whole.slice(0, -name.length) : ''];
    return rests.some((rest) => rest !== '' && titles.some((title) => title === rest || ([...rest].length >= 2 && title.startsWith(rest))));
  });
  const start = whole !== '';
  return {
    both: both ? 1 : 0, song: song ? 1 : 0, artist: artist ? 1 : 0,
    songStart: start && titles.some((title) => title.startsWith(whole)) ? 1 : 0, artistStart: start && names.some((name) => name.startsWith(whole)) ? 1 : 0,
  };
}

/** The best known match of every kind among the found songs; `named`: an artist of exactly this name is known, even without songs. */
export function evidenceOf(q: string, rows: readonly SongRow[], named: boolean): Evidence {
  const whole = plain(q);
  const found: Evidence = { both: 0, song: 0, artist: named ? 1 : 0, songStart: 0, artistStart: 0 };
  for (const row of rows) {
    const reading = readingOf(whole, row);
    const listens = Math.max(1, row.listens ?? 0);
    // A cover or a remix does not make the title well known; the artist of it is one all the same.
    const variant = isVariantSong(row, q);
    for (const key of Object.keys(found) as (keyof Evidence)[]) {
      if (reading[key] && !(variant && (key === 'song' || key === 'songStart'))) found[key] = Math.max(found[key], listens);
    }
  }
  // A part of a name counts only when nothing is named exactly like the query: "dancing queen" is a song, not "Dancing" by Queen.
  if (!found.both && !found.song && !found.artist) {
    for (const row of rows) if (bothInPart(q, row)) found.both = Math.max(found.both, row.listens ?? 0, 1);
  }
  return found;
}

/**
 * A query written without spaces ("아이유밤편지", "newjeansditto") cut into an artist that is known and the title: the longest name first.
 * Null when there are spaces, or no known name stands at one end. korean: the name is a Korean one of three letters or more.
 */
export function cutOff(q: string, db: Db): { artist: string; title: string; korean: boolean } | null {
  if (/\s/.test(q.trim())) return null;
  const whole = plain(q);
  const known = [
    ...[...KOREAN_TO_ENGLISH].map(([name, artist]) => ({ name, artist, korean: [...name].length >= 3 })),
    ...db.artistsAtEnds(whole).map(({ name }) => ({ name: plain(name), artist: name, korean: false })),
  ];
  const fits = known.filter(({ name }) => [...name].length >= (/^[\x20-\x7e]+$/.test(name) ? 3 : 2) && name.length < whole.length && (whole.startsWith(name) || whole.endsWith(name)))
    .sort((a, b) => b.name.length - a.name.length || (a.artist < b.artist ? -1 : 1));
  const [best] = fits;
  return best ? { artist: best.artist, korean: best.korean, title: whole.startsWith(best.name) ? whole.slice(best.name.length) : whole.slice(0, -best.name.length) } : null;
}
