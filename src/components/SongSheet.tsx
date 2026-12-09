import { ExternalLink, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { findOnAppleMusic } from '../lib/platforms';
import { usePlatforms } from '../lib/prefs';
import { PlatformLogo } from './PlatformLogo';
import { formatDuration } from '../lib/normalize';
import { listJoin, tx, useLang, useT } from '../lib/i18n';
import { PLATFORM_LABEL, PLATFORM_ORDER, SOURCE_LABEL, type Credit, type Platform, type Role, type Song } from '../lib/types';
import { Cover, PreviewButton } from './Cover';
import { isProperRelease } from '../lib/merge';
import { CHECKABLE } from '../lib/filters';

/** Page of a release on the source it came from. */
const releaseUrl = (id: string) =>
  id.startsWith('discogs:') ? `https://www.discogs.com/release/${id.slice(8)}` : id.includes(':') ? undefined : `https://musicbrainz.org/release/${id}`;


const BEHIND: Role[] = ['production', 'writing', 'engineering', 'instrument'];

function CreditItem({ c }: { c: Credit }) {
  const t = useT();
  const lang = useLang();
  const aliases = [...new Set(c.evidence.map((e) => e.as).filter(Boolean))];
  // Say exactly where the credit comes from.
  const sources = [...new Set(c.evidence.map((e) => e.source))];
  const names = listJoin(sources.map((s) => SOURCE_LABEL[s]), lang);
  const why =
    c.confidence === 'low' ? t.confWhy.low : sources.includes('deezer') ? t.whyPlatform : sources.length > 1 ? t.whyAgree(names) : t.whyOne(names);
  return (
    <div className="credit">
      <div className="head">
        <span className={`dot ${c.confidence}`} />
        {tx(c.label, lang)}
        {aliases.length > 0 && <span className="badge">{t.creditedAs(aliases.join(', '))}</span>}
      </div>
      <div className="why">{t.confLabel[c.confidence]}. {why}</div>
      <ul>
        {c.evidence.map((e, i) => (
          <li key={i}>
            {e.source === 'discogs' || e.source === 'genius' ? (
              // API sources credited by name, linked to the page the data is on
              // (Discogs' terms: "Data provided by Discogs").
              <>
                <a href={e.url ?? (e.source === 'discogs' ? 'https://www.discogs.com' : 'https://genius.com')} target="_blank" rel="noreferrer">
                  {e.source === 'discogs' ? t.discogsData : t.geniusData}
                </a>
                : {tx(e.detail, lang)} ({t.scope[e.scope]})
              </>
            ) : (
              <>
                {SOURCE_LABEL[e.source]}: {tx(e.detail, lang)} ({t.scope[e.scope]})
                {e.url && <> · <a href={e.url} target="_blank" rel="noreferrer">{t.see}</a></>}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SongSheet({ song, onClose }: { song: Song; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // Apple Music: exact link only if the song is found there (checked on open).
  const [apple, setApple] = useState<string | null | 'loading'>(song.apple?.url ?? 'loading');
  useEffect(() => {
    let live = true;
    if (song.apple) return void setApple(song.apple.url);
    setApple('loading');
    findOnAppleMusic(song).then((u) => live && setApple(u), () => live && setApple(null));
    return () => void (live = false);
  }, [song]);

  // Only verified links, never guessed searches:
  // - the exact song (Deezer by ISRC, Apple Music by title + artist + duration);
  // - otherwise the album page that MusicBrainz links to that platform.
  const releases = song.album ? [song.album, ...song.releases.filter((r) => r.id !== song.album!.id)] : song.releases;
  const exact: Partial<Record<Platform, string>> = {
    ...song.trackLinks,
    deezer: song.deezer?.url,
    apple: (apple !== 'loading' ? apple : null) ?? song.trackLinks?.apple,
  };
  const links = PLATFORM_ORDER.flatMap((p) => {
    if (exact[p]) return [{ p, url: exact[p]!, album: false }];
    // An album page only from a proper release (never a DJ set, a live show or a compilation).
    const r = releases.find((x) => x.links?.[p] && (x.id === song.album?.id || isProperRelease(x)));
    return r ? [{ p, url: r.links![p]!, album: true }] : [];
  });
  // Only verified links, on the visitor's platforms (all of them if they chose none).
  const mine = usePlatforms();
  const ordered = mine.length ? links.filter((l) => mine.includes(l.p)) : links;
  // The visitor's platforms that cannot be checked and have no verified link: said in words, no button.
  const missing = mine.filter((p) => !CHECKABLE.includes(p) && !links.some((l) => l.p === p));

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="sheet" role="dialog" aria-label={song.title}>
        <button className="close" onClick={onClose} aria-label={t.close}><X size={18} /></button>
        <div className="sheet-head">
          <Cover song={song} big />
          <div className="info">
            <h2>{song.title}</h2>
            <div className="artist-meta">{song.artistCredit}</div>
            {song.version && <span className="badge version" style={{ marginLeft: 0, marginTop: 8 }}>{tx(song.version)}</span>}
          </div>
        </div>
        <div className="sheet-body">
          <div className="links" style={{ marginBottom: 18 }}>
            <PreviewButton song={song} />
            {ordered.map((l) => l.p === 'apple' && !l.album ? (
              // Apple's official badge, linking to the exact song (required next to its covers and previews).
              <a key={l.p} className="apple-badge" href={l.url} target="_blank" rel="noreferrer" title={t.songLinkTitle}>
                {/* Apple's official badge in the page's language (Apple asks for the localized one). */}
                <img
                  src={lang === 'es' ? '/brand/listen-on-apple-music-es.svg' : '/brand/listen-on-apple-music.svg'}
                  height={40}
                  alt={lang === 'es' ? 'Escúchalo en Apple Music' : 'Listen on Apple Music'}
                />
              </a>
            ) : (
              <a key={l.p} className="btn small" href={l.url} target="_blank" rel="noreferrer" title={l.album ? t.albumLinkTitle : t.songLinkTitle}>
                <PlatformLogo p={l.p} size={18} /> {PLATFORM_LABEL[l.p]}{l.album && <span className="link-scope">{t.albumTag}</span>} <ExternalLink size={13} />
              </a>
            ))}
            {missing.length > 0 && apple !== 'loading' && <span className="muted-line">{t.noExactLink(listJoin(missing.map((p) => PLATFORM_LABEL[p]), lang), missing.length > 1)}</span>}
          </div>

          <div className="block">
            <h3>{t.whatTheyDid}</h3>
            {song.credits.map((c) => <CreditItem key={c.role + c.label} c={c} />)}
            {song.credits.some((c) => BEHIND.includes(c.role)) && <div className="why" style={{ marginTop: 10 }}>{t.behindNote}</div>}
          </div>

          <div className="block">
            <h3>{t.data}</h3>
            <dl className="kv">
              {song.album && (<><dt>{t.album}</dt><dd>{song.album.title}{song.album.type && ` (${t.albumType(song.album.type)})`}</dd></>)}
              {song.date && (<><dt>{t.released}</dt><dd>{song.date}</dd></>)}
              {song.durationMs && (<><dt>{t.duration}</dt><dd>{formatDuration(song.durationMs)}</dd></>)}
              {song.isrcs.length > 0 && (<><dt>ISRC</dt><dd style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }}>{song.isrcs.join(', ')}</dd></>)}
            </dl>
          </div>

          {song.releases.length > 1 && (
            <div className="block">
              <h3>{t.alsoOn(song.releases.length)}</h3>
              <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-2)', fontSize: 14 }}>
                {song.releases.map((r) => (
                  <li key={r.id}>
                    {releaseUrl(r.id) ? <a href={releaseUrl(r.id)} target="_blank" rel="noreferrer">{r.title}</a> : r.title}
                    {r.date && ` · ${r.date.slice(0, 4)}`}
                    {r.secondary.length > 0 && ` · ${r.secondary.join(', ')}`}
                    {r.status && r.status !== 'Official' && ` · ${r.status === 'Bootleg' ? t.unofficial : r.status}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
