import { Loader2, Pause, Play, VolumeX } from 'lucide-react';
import { useT } from '../lib/i18n';
import { getPreview } from '../lib/platforms';
import { useState, useSyncExternalStore } from 'react';
import { coverForGroup } from '../lib/sources';
import type { Song } from '../lib/types';

// Vivid gradients, like light through coloured glass (white initials read on all of them).
const PALETTE = [
  'linear-gradient(135deg, #ff6a86, #c2185b)',
  'linear-gradient(135deg, #ff9f43, #e8590c)',
  'linear-gradient(135deg, #5ac8fa, #3a5bd9)',
  'linear-gradient(135deg, #a78bfa, #6d28d9)',
  'linear-gradient(135deg, #4cd98a, #0f8a6a)',
  'linear-gradient(135deg, #f472b6, #7c3aed)',
];
const inkFor = (_c: string) => '#fff';
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const colorFor = (s: string) => PALETTE[hash(s) % PALETTE.length];
const initials = (s: string) => s.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '♪';

function Fallback({ name }: { name: string }) {
  const c = colorFor(name);
  return <div className="cover-fallback" style={{ background: c, color: inkFor(c) }}>{initials(name)}</div>;
}

/** `eager`: load at once even off screen (the moving home strip: lazy loading only started each
 *  photo as it slid into view, so the circles showed empty first). */
export function Avatar({ name, src, className = 'avatar', title, eager }: { name: string; src?: string; className?: string; title?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) return <img className={className} src={src} alt="" title={title} loading={eager ? 'eager' : 'lazy'} onError={() => setBroken(true)} />;
  const c = colorFor(name);
  return <div className={className} style={{ background: c, color: inkFor(c) }}>{initials(name)}</div>;
}

/**
 * Song cover: Apple Music's artwork of the exact track → Cover Art Archive (the song's own
 * album) → coloured initials. Never a compilation's or an unrelated cover. `play` shows the
 * preview button (only where the Apple Music badge is, as Apple's terms ask).
 */
export function Cover({ song, size, play = true, big = false }: { song: Song; size?: number; play?: boolean; big?: boolean }) {
  // While searching, a song's album or cover can change (a compilation first, its own album
  // later): start over then, instead of keeping what was tried for the old one.
  const k = `${song.coverUrl ?? ''}|${song.album?.groupId ?? ''}|${song.album?.title ?? ''}|${song.mainArtists[0] ?? ''}`;
  return <CoverFor key={k} song={song} size={size} play={play} big={big} />;
}

/** The same cover in high resolution (the song sheet shows it large). */
const large = (url: string) => url.replace(/\/\d+x\d+bb\./, '/1000x1000bb.').replace(/\/front-250$/, '/front-1200');

function CoverFor({ song, size, play, big }: { song: Song; size?: number; play: boolean; big: boolean }) {
  const own = song.coverUrl && !/dzcdn\.net/.test(song.coverUrl) ? song.coverUrl : undefined;
  const candidates = ([own, coverForGroup(song.album?.groupId)].filter(Boolean) as string[]).map((u) => (big ? large(u) : u));
  const [i, setI] = useState(0);
  const state = usePreview(song.id);
  const t = useT();
  return (
    <div className="cover" style={size ? { width: size, height: size } : undefined}>
      {i < candidates.length ? (
        <img src={candidates[i]} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={() => setI(i + 1)} />
      ) : (
        <Fallback name={song.album?.title ?? song.title} />
      )}
      {play && <span
        role="button"
        tabIndex={0}
        aria-label={state === 'playing' ? t.pause : state === 'none' ? t.noPreview : t.play}
        title={state === 'none' ? t.noPreviewTitle : undefined}
        className={`play ${state !== 'idle' ? 'on' : ''} ${state}`}
        onClick={(e) => {
          e.stopPropagation();
          if (state !== 'none') togglePreview(song);
        }}
      >
        {state === 'playing' ? <Pause size={20} fill="white" /> : state === 'loading' ? <Loader2 size={20} className="spin" /> : state === 'none' ? <VolumeX size={18} /> : <Play size={20} fill="white" />}
      </span>}
    </div>
  );
}

/** A visible "play 30 s" button, next to the Apple Music badge in the song sheet. */
export function PreviewButton({ song }: { song: Song }) {
  const state = usePreview(song.id);
  const t = useT();
  return (
    <button
      type="button"
      className={`btn small preview-btn ${state}`}
      disabled={state === 'none'}
      title={state === 'none' ? t.noPreviewTitle : undefined}
      onClick={() => togglePreview(song)}
    >
      {state === 'playing' ? <Pause size={15} fill="currentColor" /> : state === 'loading' ? <Loader2 size={15} className="spin" /> : state === 'none' ? <VolumeX size={15} /> : <Play size={15} fill="currentColor" />}
      {state === 'playing' ? t.pause : state === 'none' ? t.noPreview : t.play}
    </button>
  );
}

// ---------- 30-second previews (one at a time) ----------
// The audio link is fetched when play is pressed: stored links expire after a few hours.
let audio: HTMLAudioElement | undefined;
let current: string | null = null;
let loading: string | null = null;
const unavailable = new Set<string>();
let version = 0;
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};

function stop() {
  audio?.pause();
  current = null;
  loading = null;
}

export async function togglePreview(song: Song) {
  if (current === song.id || loading === song.id) {
    stop();
    emit();
    return;
  }
  stop();
  // Safari/iOS only allow audio started by a tap: unlock the player now, before the lookup.
  audio ??= new Audio();
  audio.src = SILENT;
  audio.play().catch(() => {});
  loading = song.id;
  emit();
  const url = await getPreview(song).catch(() => null);
  if (loading !== song.id) return; // the user pressed something else meanwhile
  loading = null;
  if (!url) {
    unavailable.add(song.id);
    emit();
    return;
  }
  audio.src = url;
  audio.volume = 0.8;
  audio.onended = () => {
    current = null;
    emit();
  };
  current = song.id;
  emit();
  audio.play().catch((e: DOMException) => {
    if (current !== song.id) return;
    current = null;
    // Blocked by the browser (no tap) is not the same as a missing preview.
    if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') unavailable.add(song.id);
    emit();
  });
}

export type PreviewState = 'idle' | 'loading' | 'playing' | 'none';

export function usePreview(id: string): PreviewState {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return current === id ? 'playing' : loading === id ? 'loading' : unavailable.has(id) ? 'none' : 'idle';
}
