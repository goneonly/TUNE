/** Synthetic history files as the services give them: invented listeners, well known songs. The private fields hold SECRET. */
import { crc32, deflateRawSync } from 'node:zlib';

export const SECRET = 'SECRET-203.0.113.9';
export const KNOWN = [['Queen', 'Bohemian Rhapsody'], ['BTS', 'Dynamite'], ['IU', '좋은 날'], ['Radiohead', 'Creep']] as const;
const at = (minute: number) => new Date(Date.UTC(2024, 4, 1, 12, minute)).toISOString();

export const spotifyRow = (minute: number, [artist, title]: readonly [string, string], extra: object = {}) => ({
  ts: at(minute).replace('.000Z', 'Z'), username: SECRET, platform: `iOS ${SECRET}`, ms_played: 200_000, conn_country: 'KR', ip_addr_decrypted: SECRET,
  user_agent_decrypted: SECRET, master_metadata_track_name: title, master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album {"x": [1]}', spotify_track_uri: 'spotify:track:4u7EnebtmKWzUH433cf5Qv', episode_name: null,
  spotify_episode_uri: null, reason_start: 'clickrow', shuffle: false, offline: false, incognito_mode: false, ...extra,
});
export const spotifyYearRow = (minute: number, [artist, title]: readonly [string, string], msPlayed = 200_000) =>
  ({ endTime: at(minute).slice(0, 16).replace('T', ' '), artistName: artist, trackName: title, msPlayed });
export const youtubeRow = (minute: number, [artist, title]: readonly [string, string], extra: object = {}) => ({
  header: 'YouTube Music', title: `Watched ${title}`, titleUrl: 'https://music.youtube.com/watch?v=fJ9rUzIMcZQ',
  subtitles: [{ name: `${artist} - Topic`, url: `https://www.youtube.com/channel/${SECRET}` }], time: at(minute), products: ['YouTube'],
  activityControls: ['YouTube watch history'], ...extra,
});
export const listenBrainzRow = (minute: number, [artist, title]: readonly [string, string], mbid?: string) => ({
  listened_at: Date.parse(at(minute)) / 1000, user_name: SECRET,
  track_metadata: { track_name: title, artist_name: artist, additional_info: { media_player: SECRET }, ...(mbid ? { mbid_mapping: { recording_mbid: mbid } } : {}) },
});

const quote = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
export const csv = (rows: readonly (readonly string[])[]) => rows.map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n';
export const APPLE_COLUMNS = ['Album Name', 'Client IP Address', 'Container Artist Name', 'Device Identifier', 'Event End Timestamp', 'Event Start Timestamp', 'Event Type', 'Media Type', 'Play Duration Milliseconds', 'Song Name'];
export const appleRow = (minute: number, title: string, artist = '', extra: { type?: string; media?: string; ms?: string } = {}) =>
  ['Line one\nline two, "quoted"', SECRET, artist, SECRET, at(minute), at(minute - 3), extra.type ?? 'PLAY_END', extra.media ?? 'AUDIO', extra.ms ?? '180000', title];
export const appleTracks = (names: readonly string[]) => csv([['Track Name', 'Last Played Date', 'Is User Initiated'], ...names.map((name) => [name, '1714565000000', 'true'])]);

export interface Entry { name: string; data: string | Uint8Array; stored?: boolean; descriptor?: boolean; locked?: boolean; claims?: number }
/** A zip; `descriptor`: the sizes stand after the data and are 0 before it, as in a zip that was written as a stream. */
export function zip(entries: readonly Entry[], comment = ''): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const { name, data, stored, descriptor, locked, claims } of entries) {
    const raw = Buffer.from(data as Uint8Array);
    const packed = stored ? raw : deflateRawSync(raw);
    const file = Buffer.from(name);
    const flags = 0x800 | (descriptor ? 8 : 0) | (locked ? 1 : 0);
    const sizes = (to: Buffer, from: number, hide = false) => {
      to.writeUInt32LE(hide ? 0 : crc32(raw), from);
      to.writeUInt32LE(hide ? 0 : packed.length, from + 4);
      to.writeUInt32LE(hide ? 0 : claims ?? raw.length, from + 8);
    };
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    sizes(local, 14, descriptor);
    local.writeUInt16LE(file.length, 26);
    const after = Buffer.alloc(descriptor ? 16 : 0);
    if (descriptor) { after.writeUInt32LE(0x08074b50, 0); sizes(after, 4); }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    sizes(central, 16);
    central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(offset, 42);
    list.push(central, file);
    parts.push(local, file, packed, after);
    offset += local.length + file.length + packed.length + after.length;
  }
  const length = list.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(Buffer.byteLength(comment), 20);
  return new Uint8Array(Buffer.concat([...parts, ...list, end, Buffer.from(comment)]));
}
