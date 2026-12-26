/**
 * Album covers on top of the generated pictures (tile.ts, cover.ts). The picture comes from our own server
 * (GET /api/cover/<id>, which asks the Cover Art Archive), never straight from a third party.
 * The generated picture stays underneath: it is what shows while the cover loads and when it fails,
 * so there is never a broken-image icon and nothing moves. Only songs with `cover: true` get one.
 */
import './art.css';
import type { SongBrief } from '../api/types';
import type { Song } from '../core/types';
import { h } from './dom';

export type CoverSize = 250 | 500;

export const coverSrc = (id: string, size: CoverSize) => `/api/cover/${encodeURIComponent(id)}?size=${size}`;

/** Puts the cover over `host` (its first child goes underneath) when the song has one. Returns `host`. */
export function addCover<T extends HTMLElement>(host: T, song: { id: string; cover?: boolean }, size: CoverSize): T {
  if (!song.cover) return host;
  const img = h('img', {
    class: 'cover-art', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false', width: size, height: size,
    'aria-hidden': 'true', 'data-loading': '',
  });
  img.addEventListener('load', () => img.removeAttribute('data-loading'), { once: true });
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = coverSrc(song.id, size);
  // Already in the browser's cache: show it at once, without fading in again.
  if (img.complete && img.naturalWidth > 0) img.removeAttribute('data-loading');
  host.classList.add('has-cover');
  host.append(img);
  return host;
}

/** 3:05 from 185000 ms; '' when unknown. */
export function lengthText(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The small line under a song's name in the detail panel: '앨범 (2024) · 2:58'. Empty when nothing is known. */
export function songFacts(song: Partial<Pick<Song, 'album' | 'releaseDate' | 'lengthMs'>>): string {
  const album = song.album?.trim() || '';
  const year = /^(\d{4})/.exec(song.releaseDate ?? '')?.[1] ?? '';
  const where = album && year ? `${album} (${year})` : album || year;
  return [where, lengthText(song.lengthMs)].filter(Boolean).join(' · ');
}

/** A song as the screen knows it: the names, and from a pool also the cover, the album and the length. */
export type KnownSong = SongBrief & Partial<Pick<Song, 'album' | 'releaseDate' | 'lengthMs'>>;
