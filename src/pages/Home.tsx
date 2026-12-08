/**
 * Home page: the 3D sound-wave landscape, the artist search, this week's most-played artists
 * (Last.fm, or Deezer's chart without a key) and the visitor's recent artists.
 */
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { WaveStage } from '../components/Stage';
import { dz } from '../lib/sources';
import { tilt, untilt, useScrollReveal, useSplitReveal } from '../lib/motion';
import { apiStatus } from '../lib/extra-sources';
import { useT } from '../lib/i18n';
import { Avatar } from '../components/Cover';
import SearchBox from '../components/SearchBox';
import { deleteResult, forgetArtist, recentArtists, savedArtists, type RecentArtist } from '../lib/store';

const EXAMPLES = ['Bad Bunny', 'Rosalía', 'Mac Miller', 'Pharrell Williams', 'Max Martin'];

export default function Home() {
  const [recent, setRecent] = useState<RecentArtist[]>([]);
  // Only artists whose search finished (a half-done one would show a wrong count).
  useEffect(() => {
    savedArtists().then((done) => setRecent(recentArtists().filter((a) => done.includes(a.mbid))));
  }, []);
  const t = useT();
  const scope = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useSplitReveal(title, [t.heroTitle]);
  useScrollReveal(scope, [recent.length]);
  const [example, setExample] = useState<{ q: string; at: number }>();
  // The strip: the world's 30 most listened artists this week (Last.fm global chart, through our
  // server, when its free key is set), with photos from Deezer (exact name only). Without it, the
  // artists of Deezer's "Top Worldwide" songs. If nothing loads, the fixed examples.
  const [top, setTop] = useState<{ name: string; image?: string }[]>(EXAMPLES.map((name) => ({ name })));
  const [topFrom, setTopFrom] = useState<'lastfm' | 'deezer' | null>(null);
  useEffect(() => {
    let live = true;
    const photo = (name: string) =>
      dz<{ data?: { name: string; picture_medium?: string }[] }>(`search/artist?q=${encodeURIComponent(name)}&limit=5`)
        .then((r) => r?.data?.find((a) => a.name.toLowerCase() === name.toLowerCase() && a.picture_medium && !a.picture_medium.includes('/artist//'))?.picture_medium)
        .catch(() => undefined);
    (async () => {
      const status = await apiStatus();
      if (status.lastfm) {
        const r = await fetch('/api/lastfm/top-artists').then((x) => (x.ok ? x.json() : null)).catch(() => null);
        const names: string[] = r?.artists ?? [];
        if (names.length >= 5) {
          if (!live) return;
          setTop(names.map((name) => ({ name })));
          setTopFrom('lastfm');
          names.forEach((name) => photo(name).then((image) => live && image && setTop((l) => l.map((a) => (a.name === name ? { ...a, image } : a)))));
          return;
        }
      }
      const r = await dz<{ data?: { artist?: { id: number; name: string; picture_medium?: string } }[] }>('playlist/3155776842/tracks?limit=100', undefined, 24 * 60 * 60 * 1000).catch(() => null);
      const seen = new Set<number>();
      const list: { name: string; image?: string }[] = [];
      for (const tr of r?.data ?? []) {
        const a = tr.artist;
        if (!a?.name || seen.has(a.id)) continue;
        seen.add(a.id);
        list.push({ name: a.name, image: a.picture_medium?.includes('/artist//') ? undefined : a.picture_medium });
      }
      if (live && list.length >= 5) {
        setTop(list.slice(0, 30));
        setTopFrom('deezer');
      }
    })();
    return () => void (live = false);
  }, []);
  const [extra, setExtra] = useState<string[]>([]);
  useEffect(() => {
    document.title = `Tracksnare · ${t.tagline}`;
  }, [t]);
  useEffect(() => {
    apiStatus().then((s) => setExtra([s.genius && 'Genius', s.discogs && 'Discogs'].filter(Boolean) as string[]));
  }, []);

  return (
    <main ref={scope}>
      <section className="hero">
        <WaveStage />
        <div className="hero-inner wrap">
          <h1 ref={title} key={t.heroTitle}>
            {t.heroTitle} <span className="accent-line">{t.heroGrad}</span>
          </h1>
          <p className="lede">{t.heroText}</p>
          <div className="search-wrap hero-search">
            <SearchBox prefill={example} />
          </div>
        </div>
      </section>

      <section className="marquee" aria-label={t.tryWith}>
        <div className="marquee-label wrap">{t.tryWith}</div>
        <div className="marquee-track" style={{ animationDuration: `${Math.max(top.length * 2 > 20 ? top.length : top.length * 2, 10) * 4.5}s` }}>
          {[0, 1].map((copy) => (
            <div className="marquee-row" key={copy} aria-hidden={copy === 1}>
              {(top.length < 10 ? [...top, ...top] : top).map((a, i) => (
                <button
                  key={`${a.name}-${i}`}
                  className="artist-pill"
                  tabIndex={copy || i >= top.length ? -1 : 0}
                  onClick={() => {
                    setExample({ q: a.name, at: Date.now() });
                  }}
                >
                  <Avatar name={a.name} src={a.image} className="pill-photo" />
                  <span>{a.name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>

      <div className="wrap page-body">
        {recent.length > 0 && (
          <section>
            <div className="section-head reveal">
              <h2>{t.yourArtists}</h2>
              <span className="count">{String(recent.length).padStart(2, '0')}</span>
            </div>
            <div className="recent-grid">
              {recent.map((a) => (
                <a key={a.mbid} className="card reveal" href={`#/artista/${a.mbid}`} onPointerMove={tilt} onPointerLeave={untilt}>
                  <button
                    className="remove"
                    aria-label={t.removeArtist(a.name)}
                    onClick={(e) => {
                      e.preventDefault();
                      forgetArtist(a.mbid);
                      deleteResult(a.mbid);
                      setRecent((list) => list.filter((x) => x.mbid !== a.mbid));
                    }}
                  >
                    <X size={14} strokeWidth={2.6} />
                  </button>
                  <Avatar name={a.name} src={a.image} className="card-photo" />
                  <div className="card-text">
                    <div className="name">{a.name}</div>
                    {a.songs != null && <div className="meta">{t.nSongs(a.songs)}</div>}
                  </div>
                  <span className="card-glare" aria-hidden="true" />
                </a>
              ))}
            </div>
          </section>
        )}

        <section className="how" aria-label={t.howTitle}>
          <h2 className="reveal">{t.howTitle}</h2>
          <div className="how-grid">
            {[[t.how1t, t.how1], [t.how2t, t.how2], [t.how3t, t.how3]].map(([h, p], i) => (
              <div className="how-step reveal" key={h}>
                <div className="n">0{i + 1}</div>
                <h3>{h}</h3>
                <p>{p}</p>
              </div>
            ))}
          </div>
        </section>

      <footer className="footer">
        {t.dataFrom} <a href="https://musicbrainz.org" target="_blank" rel="noreferrer">MusicBrainz</a>, <a href="https://www.deezer.com" target="_blank" rel="noreferrer">Deezer</a>
        {extra.map((n) => <span key={n}>, <a href={n === 'Genius' ? 'https://genius.com' : 'https://www.discogs.com'} target="_blank" rel="noreferrer">{n}</a></span>)}.{' '}
        {t.notComplete}
        <div style={{ marginTop: 8 }}>
          {t.logosCredit} <a href="https://simpleicons.org" target="_blank" rel="noreferrer">Simple Icons</a>.
          {topFrom && (
            <> {t.topArtistsFrom} <a href={topFrom === 'lastfm' ? 'https://www.last.fm/charts' : 'https://www.deezer.com/playlist/3155776842'} target="_blank" rel="noreferrer">{topFrom === 'lastfm' ? 'Last.fm' : 'Deezer'}</a>.</>
          )}
        </div>
      </footer>
      </div>
    </main>
  );
}
