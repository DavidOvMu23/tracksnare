/**
 * Home page: the 3D sound-wave landscape, the artist search, this week's most-played artists
 * (from Apple Music's chart) and the visitor's recent artists.
 */
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { WaveStage } from '../components/Stage';
import { photosByMbids, photosForArtists } from '../lib/photo';
import { tilt, untilt, useScrollReveal, useSplitReveal } from '../lib/motion';
import { apiStatus } from '../lib/extra-sources';
import { useT } from '../lib/i18n';
import { Avatar } from '../components/Cover';
import SearchBox from '../components/SearchBox';
import { deleteResult, forgetArtist, loadResult, RECENT_COUNT_VERSION, recentArtists, recountArtist, savedArtists, type RecentArtist } from '../lib/store';
import { recentShared } from '../lib/sharedClient';
import { getPlatforms } from '../lib/prefs';
import type { SharedSummary } from '../lib/shared';
import { rememberPreview } from '../lib/preview';

const EXAMPLES = ['Bad Bunny', 'Rosalía', 'Mac Miller', 'Pharrell Williams', 'Max Martin'];

export default function Home() {
  const [recent, setRecent] = useState<RecentArtist[]>([]);
  const [credits, setCredits] = useState<Record<string, string>>({});
  // Only artists whose search finished (a half-done one would show a wrong count).
  useEffect(() => {
    const ctrl = new AbortController();
    savedArtists().then((done) => {
      // Photos saved by older versions came from Deezer: not shown; Wikimedia Commons instead.
      const list = recentArtists()
        .filter((a) => done.includes(a.mbid))
        .map((a) => (a.image && /dzcdn\.net/.test(a.image) ? { ...a, image: undefined } : a));
      setRecent(list);
      // Counts saved by older versions counted every recording: counted again, as the artist page does.
      // (Loaded only then: the home page does not load the search code.)
      const old = list.filter((x) => x.counted !== RECENT_COUNT_VERSION);
      if (old.length) {
        void Promise.all([import('../lib/filters'), import('../lib/bands')]).then(async ([{ countOn, COUNT_VERSION }, { rejoined }]) => {
          for (const a of old) {
            const stored = await loadResult(a.mbid);
            if (!stored || ctrl.signal.aborted) continue;
            const r = await rejoined(stored, loadResult);
            const songs = countOn(r, getPlatforms());
            recountArtist(a.mbid, songs, COUNT_VERSION);
            setRecent((l) => l.map((x) => (x.mbid === a.mbid ? { ...x, songs } : x)));
          }
        });
      }
      // All of them at once (a few requests), and at once on later visits (remembered).
      photosByMbids(
        list.filter((x) => !x.image || /wikimedia\.org/.test(x.image)).map((x) => x.mbid),
        (mbid, ph) => {
          if (ctrl.signal.aborted) return;
          setRecent((l) => l.map((x) => (x.mbid === mbid ? { ...x, image: ph.url } : x)));
          setCredits((c) => ({ ...c, [mbid]: ph.credit }));
        },
        ctrl.signal,
      ).catch(() => {});
    });
    return () => ctrl.abort();
  }, []);
  // What other visitors searched lately (shared searches, server/shared.ts): open at once.
  const [others, setOthers] = useState<(SharedSummary & { image?: string; credit?: string })[]>([]);
  useEffect(() => {
    const ctrl = new AbortController();
    recentShared(ctrl.signal).then((list) => {
      if (ctrl.signal.aborted || !list.length) return;
      setOthers(list);
      photosByMbids(
        list.map((x) => x.mbid),
        (mbid, ph) => !ctrl.signal.aborted && setOthers((l) => l.map((x) => (x.mbid === mbid ? { ...x, image: ph.url, credit: ph.credit } : x))),
        ctrl.signal,
      ).catch(() => {});
    });
    return () => ctrl.abort();
  }, []);
  // The visitor's own artists are already in their list above.
  const othersShown = others.filter((x) => !recent.some((r) => r.mbid === x.mbid)).slice(0, 12);
  const t = useT();
  const scope = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useSplitReveal(title, [t.heroTitle]);
  useScrollReveal(scope, [recent.length, othersShown.length]);
  const [example, setExample] = useState<{ q: string; at: number }>();
  // The strip: the most played artists this week on Apple Music (Apple's public chart, through
  // our proxy), with their Wikimedia Commons photo, found on Wikidata by their Apple Music artist ID (or, failing that, as the only musician with that exact name).
  // If nothing loads, the fixed examples.
  const [top, setTop] = useState<{ name: string; image?: string; credit?: string }[]>(EXAMPLES.map((name) => ({ name })));
  const [topFrom, setTopFrom] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const load = () => fetch('/api/apple/chart-artists', { signal: ctrl.signal, cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      // Not through the browser cache (the server keeps it 6 h): a cancelled twin request held a
      // cache lock that made this one wait ~20 s. One retry: a cold server can miss the first time.
      const r = (await load()) ?? (ctrl.signal.aborted ? null : await new Promise((ok) => setTimeout(ok, 3000)).then(load));
      // Older cached answers are plain names (no Apple ID, so no photo).
      const list: { name: string; appleId?: string }[] = (r?.artists ?? [])
        .map((a: any) => (typeof a === 'string' ? { name: a } : a))
        .filter((a: any) => typeof a?.name === 'string');
      if (ctrl.signal.aborted || list.length < 5) return;
      setTop(list.map(({ name }) => ({ name })));
      setTopFrom(true);
      await photosForArtists(
        list,
        (name, ph) => !ctrl.signal.aborted && setTop((l) => l.map((x) => (x.name === name ? { ...x, image: ph.url, credit: ph.credit } : x))),
        ctrl.signal,
      ).catch(() => {});
    })();
    return () => ctrl.abort();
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
                  <Avatar name={a.name} src={a.image} className="pill-photo" eager title={a.credit && `Photo: ${a.credit} (Wikimedia Commons)`} />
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
                <a key={a.mbid} className="card reveal" href={`#/artista/${a.mbid}?guardada`} onPointerMove={tilt} onPointerLeave={untilt}>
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
                  <Avatar name={a.name} src={a.image} className="card-photo" title={credits[a.mbid] && `Photo: ${credits[a.mbid]} (Wikimedia Commons)`} />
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

        {othersShown.length > 0 && (
          // Smaller than the visitor's own artists: a compact list, not cards.
          <section className="others">
            <div className="section-head minor reveal">
              <h2>{t.recentlySearched}</h2>
              <span className="count">{String(othersShown.length).padStart(2, '0')}</span>
            </div>
            <p className="section-hint reveal">{t.recentlySearchedHint}</p>
            <div className="others-list">
              {othersShown.map((a) => (
                <a
                  key={a.mbid}
                  className="other reveal"
                  href={`#/artista/${a.mbid}?compartida`}
                  onClick={() => rememberPreview(a.mbid, { name: a.name, image: a.image, credit: a.credit })}
                >
                  <Avatar name={a.name} src={a.image} className="avatar other-photo" title={a.credit && `Photo: ${a.credit} (Wikimedia Commons)`} />
                  <span className="other-text">
                    <span className="name">{a.name}</span>
                    <span className="meta">{t.nSongs(a.songs)} · {a.depth === 'quick' ? t.depthQuick : t.depthDeep} · {t.ago(Date.now() - a.finishedAt)}</span>
                  </span>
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
          {t.logosCredit}
          {topFrom && (
            <> {t.topArtistsFrom} <a href="https://www.apple.com/apple-music/" target="_blank" rel="noreferrer">Apple Music</a>. {t.photosFrom}</>
          )}
        </div>
        <div style={{ marginTop: 8 }}>
          {extra.includes('Discogs') && <div style={{ marginBottom: 8 }}>{t.discogsNotice}</div>}
          {t.notAffiliated} <a href="#/legal">{t.legalLink}</a> · <a href="#/licencias">{t.licensesLink}</a> · <a href="#/fotos">{t.photoCreditsLink}</a> · <a href="https://github.com/DavidOvMu23/tracksnare" target="_blank" rel="noreferrer">GitHub</a>
        </div>
      </footer>
      </div>
    </main>
  );
}
