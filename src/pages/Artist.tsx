/**
 * Artist page: runs (or loads) the research for one artist and shows it: the 3D orbit of covers,
 * counts per role, filters and tabs, the song list, the song sheet and the playlist wizard.
 */
import { ArrowLeft, Braces, Download, FileSpreadsheet, ListMusic, RefreshCw, Search, SlidersHorizontal, Users, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SongRow from '../components/SongRow';

// Opened on demand: the artist page shows without waiting for them.
const PlaylistWizard = lazy(() => import('../components/PlaylistWizard'));
const SongSheet = lazy(() => import('../components/SongSheet'));
import { Avatar } from '../components/Cover';
import RecordProgress from '../components/RecordProgress';
import { OrbitStage } from '../components/Stage';
import { useCountUp, useSplitReveal } from '../lib/motion';
import { artistBands, bandFormerName, coverForGroup, mb, type Band } from '../lib/sources';
import { artistPhoto, type Photo } from '../lib/photo';
import { useArtistPreview } from '../lib/preview';
import { albumKey } from '../lib/normalize';
import { download, fileSlug, toCsv, toJson, toM3u } from '../lib/exporters';
import { withRecordDates } from '../lib/merge';
import { applyFilters, countByView, DEFAULT_FILTERS, onMyPlatforms, foundCount, recordingsBySong, songMatches, songTotal, VIEWS, type Filters } from '../lib/filters';
import { listJoin, tx, useLang, useT, type Dict } from '../lib/i18n';
import { getDepth, usePlatforms } from '../lib/prefs';
import { bandOnly, PLATFORM_LABEL, SOURCE_LABEL, type Depth, type ResearchResult, type Song } from '../lib/types';
import { SHARED_FRESH_MS } from '../lib/shared';
import { RESULT_VERSION } from '../lib/research';
import { useResearch } from '../lib/useResearch';


export const viewLabel = (t: Dict, id: string) =>
  ({ all: t.viewAll, main: t.viewMain, featured: t.viewFeatured, production: t.viewProduction, writing: t.viewWriting, more: t.viewMore, band: t.viewBand })[id] ?? id;
const viewHint = (t: Dict, id: string) =>
  ({ all: t.hintAll, main: t.hintMain, featured: t.hintFeatured, production: t.hintProduction, writing: t.hintWriting, more: t.hintMore, band: t.hintBand })[id] ?? '';

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="sw" />
      {children}
    </label>
  );
}

export default function Artist({ mbid, openShared = false, openSaved = false }: { mbid: string; openShared?: boolean; openSaved?: boolean }) {
  const { result, progress, error, running, depth, bands, start, retry, setBandsTo, needsChoice, closeChoice, showSaved, showAlone, saved, shared } = useResearch(mbid, openShared, openSaved);
  // Adding or removing bands on a finished search (only the new bands are searched).
  const [bandsEdit, setBandsEdit] = useState(false);
  // The bands in the search, shown under the name when asked ("+ 2 bands").
  const [showBands, setShowBands] = useState(false);
  // Level picker: before a new search, for "Search again" (fresh) and to update an old result.
  const [picker, setPicker] = useState<'again' | 'update' | null>(null);
  const t = useT();
  const lang = useLang();
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [open, setOpen] = useState<Song | null>(null);
  const [wizard, setWizard] = useState(false);
  const [menu, setMenu] = useState<'export' | 'filters' | null>(null);
  const [allAliases, setAllAliases] = useState(false);
  const set = (p: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...p }));
  };

  // Only songs on the visitor's platforms (or on any platform if they chose none):
  // the goal is building playlists there.
  const mine = usePlatforms();
  // Each song at its record's first release (the list, the counts by year and the playlist alike).
  const all = useMemo(() => (result ? withRecordDates(result.songs) : undefined), [result]);
  const checked = result?.checked;
  const streaming = useMemo(() => (all ?? []).filter((s) => s.onStreaming), [all]);
  const songs = useMemo(() => streaming.filter((s) => onMyPlatforms(s, mine, checked)), [streaming, mine, checked]);
  // Their songs: the band songs with no proof they are on them stay apart (own tab, opt-in).
  const theirs = useMemo(() => songs.filter((s) => !bandOnly(s)), [songs]);
  const orJoin = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${lang === 'es' ? 'o' : 'or'} ${l[l.length - 1]}`);
  const mineNames = orJoin(mine.map((p) => PLATFORM_LABEL[p]));
  const visible = useMemo(() => applyFilters(songs, filters), [songs, filters]);
  const counts = useMemo(() => countByView(songs, filters), [songs, filters]);
  const a = result?.artist;

  // Covers orbiting the artist in the 3D header: a quarter of the places for their studio
  // albums, the rest one per album of the songs found (the orbit mixes them, src/lib/orbitMix.ts).
  // Before the first search there is no result yet: the name and photo the suggestions showed
  // fill the stage, and the level question waits until the photo is in place.
  const { preview, ready: previewReady } = useArtistPreview(mbid, needsChoice && !result);
  const name = a?.name ?? preview?.name;
  // Photo from Wikimedia Commons, with its author and licence (photo.ts).
  const [ph, setPh] = useState<Photo | undefined>();
  useEffect(() => {
    setPh(undefined);
    const ctrl = new AbortController();
    artistPhoto(mbid, ctrl.signal).then((x) => !ctrl.signal.aborted && setPh(x));
    return () => ctrl.abort();
  }, [mbid]);
  const photo = ph?.big ?? ph?.url ?? preview?.image;
  const photoCredit = ph ?? (preview?.credit ? { credit: preview.credit, page: preview.page ?? '' } : undefined);
  const studio = useStudioAlbums(a?.mbid, a?.name);
  const ownCovers = useMemo(() => studio.map((x) => x.url), [studio]);
  const coverUrls = useMemo(() => otherCovers(theirs, studio), [theirs, studio]);
  const title = useRef<HTMLHeadingElement>(null);
  useSplitReveal(title, [name]);

  useEffect(() => {
    if (a) document.title = `${a.name} · Tracksnare`;
    return () => void (document.title = `Tracksnare · ${t.tagline}`);
  }, [a, t]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    setTimeout(() => document.addEventListener('click', close, { once: true }));
    return () => document.removeEventListener('click', close);
  }, [menu]);

  // Fetched once the page is shown, so opening a song or the wizard is instant.
  useEffect(() => {
    const t = setTimeout(() => {
      void import('../components/SongSheet');
      void import('../components/PlaylistWizard');
    }, 1500);
    return () => clearTimeout(t);
  }, []);

  const onOpen = useCallback((s: Song) => setOpen(s), []);
  // Songs, not recordings: a live version or a re-recording is the same song (as in the tabs).
  const stats = useMemo(() => {
    const c = countByView(songs, { ...DEFAULT_FILTERS, versions: false });
    // The songs where they are heard (the same number as searching the artist alone, band songs
    // they sing on included), then "+ N" the bands add: together, "All".
    const heard = VIEWS.find((v) => v.id === 'all')!.roles;
    const theirs = (s: Song) => s.roles.some((r) => r !== 'band' && heard.includes(r));
    const theirsOnly = bands.length ? songTotal(songs.filter((s) => theirs(s) && songMatches(s, DEFAULT_FILTERS, heard))) : c.all;
    return { all: c.all, songs: theirsOnly, fromBands: c.all - theirsOnly, own: c.main, feat: c.featured, prod: c.production, writing: c.writing };
  }, [songs, bands.length]);
  const panel = useRef<HTMLElement>(null);
  // "from the band" or "from the bands" (the bands added to the search).
  const bandCount = bands.length;
  // While searching, counted like the numbers above (songs where they are heard, each once).
  const found = useMemo(() => Math.max(foundCount(all ?? []), stats.all), [all, stats.all]);
  // Songs where they are heard that are not shown, counted the same way: not on any streaming
  // platform, or not on the visitor's.
  const onStreaming = useMemo(() => Math.max(foundCount(streaming), stats.all), [streaming, stats.all]);
  const hidden = found - onStreaming;
  const hiddenMine = onStreaming - stats.all;
  // "+2 versions" on a song while each song is shown once.
  const recordings = useMemo(() => recordingsBySong(songs.filter((s) => songMatches(s, { ...filters, query: '' }))), [songs, filters]);

  const exportAs = (fmt: 'csv' | 'json' | 'm3u') => {
    if (!result) return;
    const base = fileSlug(`${result.artist.name}-${viewLabel(t, filters.view)}`);
    if (fmt === 'csv') download(`${base}.csv`, toCsv(visible), 'text/csv;charset=utf-8');
    if (fmt === 'json') download(`${base}.json`, toJson(result, visible), 'application/json');
    if (fmt === 'm3u') download(`${base}.m3u8`, toM3u(visible, result.artist.name), 'audio/x-mpegurl');
  };

  // Group rows by year when sorted by date.
  let lastYear: number | undefined | null = null;
  const byDate = filters.sort !== 'title';

  return (
    <>
      <section className="stage-hero">
        <OrbitStage photo={photo} own={ownCovers} covers={coverUrls} fallback={<Avatar name={name ?? '…'} src={photo} className="artist-photo" />} />
        <div className="stage-copy wrap">
          <h1 ref={title} key={name ?? ''} style={{ '--fit': titleFit(name ?? '') } as React.CSSProperties}>{name ?? '…'}</h1>
          {a && (
            <div className="facts">
              {[a.type === 'Group' ? t.group : t.artist, a.country, a.lifeSpan?.begin && t.since(a.lifeSpan.begin.slice(0, 4))].filter(Boolean).join(' · ')}
            </div>
          )}
          {/* The bands in this search, by name under the title (which keeps the artist's alone):
              two at most, the rest behind "+ N more". */}
          {a && bands.length > 0 && (() => {
            const names = bands.map((id) => a.identities.find((i) => i.id === id)).filter((b): b is NonNullable<typeof b> => !!b);
            const shown = showBands || names.length <= 2 ? names : names.slice(0, 2);
            return (
              <div className="with-bands">
                {/* Not a link to the band's page (that would leave this search): its songs, here. */}
                {shown.map((b) => (
                  <button key={b.id} className="band-chip" title={t.bandSongsHere(b.name)} onClick={() => {
                    set({ view: 'band', query: b.name });
                    panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}>+ {b.name}</button>
                ))}
                {names.length > shown.length && (
                  <button className="bands-more" onClick={() => setShowBands(true)}>{t.nMore(names.length - shown.length)}</button>
                )}
              </div>
            );
          })()}
          {photoCredit && (
            <div className="photo-credit">
              {/* CC licences: author, licence (linked) and source; the photo is cropped to fit. */}
              {t.photoBy}{' '}
              {'author' in photoCredit && photoCredit.author ? (
                <>
                  <a href={photoCredit.page} target="_blank" rel="noreferrer">{photoCredit.author}</a>
                  {photoCredit.licence && (
                    <>
                      {' · '}
                      {photoCredit.licenceUrl ? <a href={photoCredit.licenceUrl} target="_blank" rel="noreferrer license">{photoCredit.licence}</a> : photoCredit.licence}
                    </>
                  )}
                </>
              ) : (
                <a href={photoCredit.page} target="_blank" rel="noreferrer">{photoCredit.credit}</a>
              )}{' '}
              · Wikimedia Commons · {t.cropped}
            </div>
          )}
          {a && songs.length > 0 && (
            <div className="stats">
              {([
                [stats.songs, t.statsSongs, 'lead'],
                ...(stats.fromBands > 0 ? [[stats.fromBands, t.statsFromBands(bandCount), 'lead plus']] : []),
                [stats.own, t.statsOwn, ''],
                [stats.feat, t.statsFeat, ''],
                [stats.prod, t.statsProd, ''],
                [stats.writing, t.statsWriting, ''],
              ] as [number, string, string][]).map(([n, label, tone]) => <BigStat key={label} n={n} label={label} tone={tone} />)}
            </div>
          )}
          {a && (() => {
            // Its other names, and apart the groups it is in (being in a group is not another name).
            const names = [...a.identities.filter((i) => i.kind === 'alias' || i.kind === 'person').map((i) => i.name), ...(a.aliases ?? [])]
              .filter((n, i, all) => all.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i && n.toLowerCase() !== a.name.toLowerCase());
            const groups = a.identities.filter((i) => i.kind === 'group').map((i) => i.name);
            const line = (label: string, list: string[]) => {
              const shown = allAliases ? list : list.slice(0, 4);
              return (
                <div className="names-line">
                  <span className="k">{label}</span>{shown.join(', ')}
                  {list.length > shown.length && <> {t.and} <button className="linkbtn" onClick={() => setAllAliases(true)}>{t.moreNames(list.length - shown.length)}</button></>}
                </div>
              );
            };
            return (
              <>
                {names.length > 0 && line(t.alsoAs, names)}
                {groups.length > 0 && line(t.groupsLabel, groups)}
              </>
            );
          })()}
          <div className="hero-actions">
            <button className="btn primary" disabled={!songs.length} onClick={() => setWizard(true)}><ListMusic size={18} /> {t.createPlaylist}</button>
            <div className="rel">
              <button className="btn" disabled={!songs.length} onClick={() => setMenu(menu === 'export' ? null : 'export')}><Download size={17} /> {t.download}</button>
              {menu === 'export' && (
                <div className="menu export" onClick={(e) => e.stopPropagation()}>
                  {([
                    ['csv', FileSpreadsheet, t.csvOpt, t.csvDesc],
                    ['json', Braces, t.jsonOpt, t.jsonDesc],
                    ['m3u', ListMusic, t.m3uOpt, t.m3uDesc],
                  ] as const).map(([fmt, Icon, title, desc]) => (
                    <button key={fmt} onClick={() => exportAs(fmt)}>
                      <span className="opt-icon"><Icon size={18} /></span>
                      <span><span className="opt-t">{title}</span><span className="opt-d" style={{ display: 'block' }}>{desc}</span></span>
                    </button>
                  ))}
                  <div className="sep" />
                  <div className="menu-note">{t.downloadsWhatYouSee(visible.length)}</div>
                </div>
              )}
            </div>
            {!running && result?.finishedAt && (
              <button className="btn icon" title={t.searchAgain} aria-label={t.searchAgain} onClick={() => setPicker('again')}><RefreshCw size={17} /></button>
            )}
          </div>
          {(running || result) && (
            <div className="depth-row" title={depth === 'quick' ? t.depthQuickHint : t.depthDeepHint}>
              <span className="depth-label">{t.depthLabel}</span>
              <span className="depth-badge">{depth === 'quick' ? t.depthQuick : t.depthDeep}</span>
              {!running && result?.timing && !result.sharedFrom && (
                <span className="took">· {t.tookTime(duration(result.timing.totalMs))}</span>
              )}
              {!running && result?.sharedFrom && (
                <span className="took" title={t.sharedNoteHint}>· {t.sharedNote(t.ago(Date.now() - result.sharedFrom))}</span>
              )}
              {!running && result?.finishedAt && result.artist.identities.some((i) => i.kind === 'group') && (
                <button className="bands-edit" onClick={() => setBandsEdit(true)}><Users size={14} /> {t.bandsButton}</button>
              )}
            </div>
          )}
          <div className="mine-note">
            {running && t.checkingPlatforms}
            {!running && hiddenMine > 0 && t.hiddenNotOnYours(hiddenMine, mineNames)}
          </div>
        </div>
      </section>

    <main className="page wrap">

      {!running && result && result.version < RESULT_VERSION && (
        <div className="outdated">
          <div>
            <b>{t.outdatedTitle}</b>
            <ul>
              {Array.from({ length: RESULT_VERSION - result.version }, (_, i) => t.changes[result.version + 1 + i]).filter(Boolean).map((c) => <li key={c}>{c}</li>)}
            </ul>
          </div>
          <button className="btn" onClick={() => setPicker('update')}><RefreshCw size={16} /> {t.updateSearch}</button>
        </div>
      )}

      {error && (
        <div className="error-box">
          {tx(error, lang)} <button className="linkbtn" onClick={retry}>{t.retry}</button>
        </div>
      )}

      {running && progress && (
        <div className="progress-card" role="status">
          <RecordProgress ratio={progress.ratio} found={found} confirmed={stats.all} photo={photo} />
          <div className="text">
            <div className="msg">{tx(progress.message, lang)}</div>
            <div className="progress-stats">
              <BigStat n={stats.all} label={t.progressConfirmed} tone="lead" />
              <BigStat n={found} label={t.progressFound} tone="" />
            </div>
            <div className="sub">{found > 0 ? t.foundSoFar(stats.all, found) : t.searchingAll}</div>
            <div className="bar"><div style={{ width: `${Math.max(4, progress.ratio * 100)}%` }} /></div>
            <SearchClock message={progress.message} />
            <div className="deep-note">{t.coversNote}</div>
          </div>
        </div>
      )}

      {songs.length > 0 && (
        <section className="panel" ref={panel}>
          <nav className="tab-bar" aria-label={t.contributionType}>
            {VIEWS.filter((v) => v.id !== 'band' || counts.band > 0 || filters.view === 'band').map((v) => (
              <button key={v.id} className={`tab ${filters.view === v.id ? 'on' : ''}`} title={viewHint(t, v.id)} onClick={() => set({ view: v.id })}>
                {viewLabel(t, v.id)} <span className="count">{counts[v.id]}</span>
              </button>
            ))}
          </nav>
          <div className="toolbar">
            <div className="search-wrap">
              <div className="search compact">
                <Search size={17} />
                <input placeholder={t.searchInDisco} value={filters.query} onChange={(e) => set({ query: e.target.value })} aria-label={t.searchInDiscoLabel} />
              </div>
            </div>
            <select className="select" value={filters.sort} onChange={(e) => set({ sort: e.target.value as Filters['sort'] })} aria-label={t.sortLabel}>
              <option value="newest">{t.newest}</option>
              <option value="oldest">{t.oldest}</option>
              <option value="title">{t.titleAZ}</option>
            </select>
            <div className="rel">
              <button className="btn icon" aria-label={t.moreFilters} onClick={() => setMenu(menu === 'filters' ? null : 'filters')}><SlidersHorizontal size={17} /></button>
              {menu === 'filters' && (
                <div className="menu" style={{ padding: 14, minWidth: 260 }} onClick={(e) => e.stopPropagation()}>
                  <Toggle checked={filters.versions} onChange={(v) => set({ versions: v })}>{t.versionsToggle}</Toggle>
                  <div className="field">{t.minConfidence}</div>
                  <select className="select" style={{ width: '100%' }} value={filters.minConfidence} onChange={(e) => set({ minConfidence: e.target.value as Filters['minConfidence'] })}>
                    <option value="low">{t.confAll}</option>
                    <option value="medium">{t.confMedium}</option>
                    <option value="high">{t.confHigh}</option>
                  </select>
                </div>
              )}
            </div>
          </div>
          <div className="result-line">{t.resultCount(filters.versions ? songTotal(visible) : visible.length, filters.query)}{filters.versions && visible.length > songTotal(visible) && t.recordingsN(visible.length)}{filters.view !== 'all' && <> · {viewHint(t, filters.view)}</>}</div>

          <div className="songs">
            {visible.map((s, i) => {
              const sep = byDate && s.year !== lastYear;
              lastYear = s.year;
              return (
                <div key={s.id}>
                  {sep && <div className="year-sep">{s.year ?? t.noDate}</div>}
                  <SongRow song={s} n={i + 1} onOpen={onOpen} versions={filters.versions ? 0 : (recordings.get(s) ?? 1) - 1} onVersions={() => set({ versions: true, query: s.baseTitle })} />
                </div>
              );
            })}
            {visible.length === 0 && <div className="empty">{t.noMatches}</div>}
          </div>

          {result && (result.notes.length > 0 || hidden > 0) && !running && (
            <div className="notes-block">
              <b>{t.aboutResults}</b> {t.onlyDocumented(listJoin((result.sources ?? ['musicbrainz', 'deezer']).map((s) => SOURCE_LABEL[s]), lang))}
              {hidden > 0 && <> {t.hiddenOffStreaming(hidden)}</>}
              <ul>{result.notes.map((n) => <li key={n}>{tx(n, lang)}</li>)}</ul>
            </div>
          )}
        </section>
      )}

      {!running && !error && result && songs.length === 0 && <div className="empty">{t.nothingFound}</div>}

      {open && <Suspense fallback={null}><SongSheet song={open} onClose={() => setOpen(null)} /></Suspense>}
      {bandsEdit && result && (
        <BandsEditor
          mbid={mbid}
          name={result.artist.name}
          current={bands}
          onApply={(ids) => {
            setBandsEdit(false);
            if (ids.join() !== bands.join()) setBandsTo(ids);
          }}
          onClose={() => setBandsEdit(false)}
        />
      )}
      {((needsChoice && previewReady) || picker) && (
        <DepthPicker
          mode={picker ?? 'new'}
          mbid={mbid}
          current={result?.depth}
          currentBands={bands}
          offers={picker ? [] : [saved, shared].filter((r): r is ResearchResult => !!r)}
          mine={saved ?? undefined}
          onKeep={() => { setPicker(null); showSaved(); }}
          onAlone={() => { setPicker(null); showAlone(); }}
          onPick={(d, withBands, base, scratch) => {
            setPicker(null);
            // "From scratch": like "Search again", no saved answer is used (here or in the shared cache).
            start(d, picker === 'again' || !!scratch, withBands, base);
          }}
          // Closing before the first search goes back; otherwise what is there stays.
          // With a search on screen it stays; before the first one, back home.
          onClose={() => (picker ? setPicker(null) : result ? closeChoice() : (location.hash = '#/'))}
        />
      )}
      {wizard && result && <Suspense fallback={null}><PlaylistWizard songs={songs} artist={result.artist.name} groups={result.artist.identities.filter((i) => i.kind === 'group').map((i) => i.name)} initialView={filters.view} onClose={() => setWizard(false)} /></Suspense>}
    </main>
    </>
  );
}

function BigStat({ n, label, tone }: { n: number; label: string; tone: string }) {
  const ref = useCountUp(n);
  return (
    <div className={`stat ${tone}`}>
      <b ref={ref as React.RefObject<HTMLElement>}>{n}</b>
      <span>{label}</span>
    </div>
  );
}

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (x: number) => String(x).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

/**
 * Time spent, and an estimate for the current step only: from its own "x de y" counter and the
 * pace it is going at. A total for the whole search would be a guess (later steps depend on
 * what this one finds), so it is not shown.
 */
function SearchClock({ message }: { message: string }) {
  const t = useT();
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [phase, setPhase] = useState<{ name: string; t0: number; done0: number } | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const m = /(\d+) de (\d+)/.exec(message);
  const name = message.replace(/\d+/g, '#');
  useEffect(() => {
    if (m && phase?.name !== name) setPhase({ name, t0: Date.now(), done0: Number(m[1]) });
    if (!m && phase) setPhase(null);
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  let left: string | null = null;
  if (m && phase?.name === name) {
    const done = Number(m[1]);
    const total = Number(m[2]);
    const spent = now - phase.t0;
    const rate = (done - phase.done0) / spent;
    if (spent > 8000 && done - phase.done0 >= 3 && rate > 0) {
      const ms = (total - done) / rate;
      left = ms < 20000 ? t.phaseLeftSoon : t.phaseLeft(t.minutes(Math.round(ms / 60000)));
    }
  }
  return (
    <div className="clock">
      {t.elapsed(mmss(now - start))}
      {left && ` · ${left}`}
    </div>
  );
}

/**
 * The artist's bands (MusicBrainz), with a switch each. The search asks the same thing first, so
 * it is answered from the cache then. `picked` gives only bands that are still the artist's (an id
 * from an old search that is gone is dropped).
 */
function useBandChoice(mbid: string, current: string[]) {
  const [bands, setBands] = useState<Band[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(current));
  useEffect(() => {
    const ctrl = new AbortController();
    artistBands(mbid, ctrl.signal).then(
      async (list) => {
        if (ctrl.signal.aborted) return;
        setBands(list);
        // The name each band had before, once the list is shown (Apple Music may list it apart).
        for (const b of list) {
          const formerly = await bandFormerName(b.id, ctrl.signal).catch(() => undefined);
          if (ctrl.signal.aborted) return;
          if (formerly) setBands((l) => l && l.map((x) => (x.id === b.id ? { ...x, formerly } : x)));
        }
      },
      () => !ctrl.signal.aborted && setBands([]),
    );
    return () => ctrl.abort();
  }, [mbid]);
  const toggle = (id: string) =>
    setChosen((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const picked = () => (bands ?? []).filter((b) => chosen.has(b.id)).map((b) => b.id);
  return { bands, chosen, toggle, picked };
}

function BandToggles({ bands, chosen, toggle }: { bands: Band[]; chosen: Set<string>; toggle: (id: string) => void }) {
  const t = useT();
  return (
    <div className="bands-list">
      {bands.map((b) => (
        <label key={b.id} className="toggle">
          <input type="checkbox" checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
          <span className="sw" />
          {b.name}
          {b.formerly && <span className="band-years">{t.bandFormerly(b.formerly)}</span>}
          {b.years && <span className="band-years">{b.years}</span>}
        </label>
      ))}
    </div>
  );
}

/** Adds or removes bands on a finished search, without searching the artist again. */
function BandsEditor({ mbid, name, current, onApply, onClose }: { mbid: string; name: string; current: string[]; onApply: (bands: string[]) => void; onClose: () => void }) {
  const t = useT();
  const { bands, chosen, toggle, picked } = useBandChoice(mbid, current);
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="modal depth-modal" role="dialog" aria-label={t.bandsEditTitle}>
        <button className="close" onClick={onClose} aria-label={t.close}><X size={18} /></button>
        <h2>{t.bandsEditTitle}</h2>
        <p className="lead">{t.bandsEditLead(name)}</p>
        {bands === null ? (
          <p className="bands-note loading">{t.bandsLoading}</p>
        ) : bands.length ? (
          <div className="bands-pick">
            <BandToggles bands={bands} chosen={chosen} toggle={toggle} />
            <p className="bands-note">{t.bandsLead}</p>
          </div>
        ) : (
          <p className="bands-note loading">{t.bandsNone}</p>
        )}
        <div className="bands-actions">
          <button className="btn primary" disabled={!bands?.length} onClick={() => onApply(picked())}>{t.bandsApply}</button>
        </div>
      </div>
    </>
  );
}

/**
 * The level (and bands) of a search. `offers`: searches of the artist already made (the one saved
 * here, `mine`, and another visitor's), each shown on the levels it can stand for (a deep one
 * does for both): picking such a level opens the newest of them, unless the visitor asks to
 * search from scratch.
 */
function DepthPicker({ mode, mbid, current, currentBands, offers = [], mine, onKeep, onAlone, onPick, onClose }: { mode: 'new' | 'again' | 'update'; mbid: string; current?: Depth; currentBands: string[]; offers?: ResearchResult[]; mine?: ResearchResult; onKeep?: () => void; onAlone?: () => void; onPick: (d: Depth, bands: string[], base?: ResearchResult, scratch?: boolean) => void; onClose: () => void }) {
  const t = useT();
  const last = current ?? getDepth();
  const { bands, chosen, toggle, picked } = useBandChoice(mbid, currentBands);
  const [scratch, setScratch] = useState(false);
  const baseFor = (d: Depth) =>
    scratch ? undefined : offers.filter((r) => r.depth === 'deep' || d === 'quick').sort((x, y) => (y.finishedAt ?? 0) - (x.finishedAt ?? 0))[0];
  // Already searched here: the window asks which search to see; making another one is folded away.
  const viewing = !!mine && !!onKeep;
  const [more, setMore] = useState(!viewing);
  const choosing = viewing && !more;
  const mineBands = (mine?.bands ?? []).map((id) => mine!.artist.identities.find((i) => i.id === id)?.name).filter((n): n is string => !!n);
  const mineMeta = mine ? `${mine.depth === 'quick' ? t.depthQuick : t.depthDeep} · ${t.ago(Date.now() - (mine.finishedAt ?? 0))}` : '';
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="modal depth-modal" role="dialog" aria-label={choosing ? t.viewTitle : t.depthTitle}>
        <button className="close" onClick={onClose} aria-label={t.close}><X size={18} /></button>
        {/* "Another search": the searches already made go away (back to them with the link). */}
        {viewing && more && (
          <button className="linkbtn view-back" onClick={() => setMore(false)}><ArrowLeft size={14} />{t.backToMine}</button>
        )}
        <h2>{choosing ? t.viewTitle : t.depthTitle}</h2>
        <p className="lead">{choosing ? t.viewLead : mode === 'again' ? t.depthLeadAgain : mode === 'update' ? t.depthLeadUpdate : t.depthLead}</p>
        {choosing && (
          <div className="view-list">
            {/* The search as it was made (with its bands), and the artist alone: both at once. */}
            <button className="option keep" onClick={onKeep} autoFocus>
              <div className="t">{mineBands.length ? t.keepWith(mine!.artist.name, listJoin(mineBands)) : mine!.artist.name}<span className="tag">{t.offerInstant}</span></div>
              <div className="d">{t.keepTitle} · {mineMeta}</div>
            </button>
            {mineBands.length > 0 && onAlone && (
              <button className="option" onClick={onAlone}>
                <div className="t">{t.keepAlone(mine!.artist.name)}<span className="tag">{t.offerInstant}</span></div>
                <div className="d">{t.keepAloneD}</div>
              </button>
            )}
            <button className="linkbtn view-more" onClick={() => setMore(true)}>{t.pickAnother}</button>
          </div>
        )}
        {more && (
          <>
            {bands === null ? (
              <p className="bands-note loading">{t.bandsLoading}</p>
            ) : bands.length > 0 && (
              <div className="bands-pick">
                <div className="bands-title">{t.bandsTitle}</div>
                <BandToggles bands={bands} chosen={chosen} toggle={toggle} />
                <p className="bands-note">{t.bandsLead}{chosen.size > 0 && ` ${t.bandsSlower}`}</p>
              </div>
            )}
            <div className="options two">
              {(['quick', 'deep'] as const).map((d) => (
                <button key={d} className={`option ${last === d ? 'on' : ''}`} onClick={() => onPick(d, picked(), baseFor(d), scratch)} autoFocus={!viewing && last === d}>
                  <div className="t">{d === 'quick' ? t.depthQuick : t.depthDeep}{d === 'deep' && <span className="tag">{t.depthMost}</span>}</div>
                  <div className="d">{d === 'quick' ? t.depthQuickHint : t.depthDeepHint}</div>
                  {(() => {
                    const base = baseFor(d);
                    if (!base) return null;
                    const age = Date.now() - (base.finishedAt ?? 0);
                    const text = base === mine ? (age < SHARED_FRESH_MS ? t.depthMine : t.depthMineOld) : age < SHARED_FRESH_MS ? t.depthShared : t.depthSharedOld;
                    return <div className="shared-ready">{text(base.depth === d ? '' : t.depthDeep, t.ago(age))}{chosen.size > 0 && ` ${t.depthSharedBands}`}</div>;
                  })()}
                </button>
              ))}
            </div>
            {offers.length > 0 && (
              <label className="toggle scratch">
                <input type="checkbox" checked={scratch} onChange={() => setScratch((x) => !x)} />
                <span className="sw" />
                {t.depthScratch}
              </label>
            )}
          </>
        )}
      </div>
    </>
  );
}


/**
 * How much the artist's name shrinks so its longest word fits on one line (about 9 letters fit at
 * full size) and a long name does not take too many lines: "Extrechinato y Tú" → 0.75.
 */
function titleFit(name: string): number {
  const longest = Math.max(0, ...name.split(/\s+/).map((w) => [...w].length));
  const total = [...name].length;
  return Math.max(0.4, Math.min(1, 9 / Math.max(1, longest), total > 20 ? Math.sqrt(20 / total) : 1));
}

/** "18 min 32 s", "45 s", "1 h 05 min". */
const duration = (ms: number) => {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  return m ? `${m} min ${s % 60} s` : `${s} s`;
};

/**
 * The artist's studio albums, straight from MusicBrainz: release groups of type Album with no
 * other type (no mixtape, compilation, live, remix, soundtrack or DJ mix), credited to them and
 * already out, with their Cover Art Archive cover.
 */
function useStudioAlbums(mbid?: string, name?: string) {
  const [albums, setAlbums] = useState<{ title: string; url: string }[]>([]);
  useEffect(() => {
    setAlbums([]);
    if (!mbid || !name) return;
    const ctrl = new AbortController();
    const today = new Date().toISOString().slice(0, 10);
    mb<any>(`release-group?artist=${mbid}&type=album&inc=artist-credits&limit=100`, ctrl.signal, 7 * 24 * 60 * 60 * 1000)
      .then(async (d) => {
        const groups = (d?.['release-groups'] ?? [])
          .filter((g: any) => !(g['secondary-types'] ?? []).length && g['first-release-date'] && g['first-release-date'] <= today)
          .filter((g: any) => (g['artist-credit'] ?? []).some((c: any) => c.artist?.id === mbid))
          .sort((x: any, y: any) => y['first-release-date'].localeCompare(x['first-release-date']));
        // Covers from the Cover Art Archive (a missing one is simply skipped by the orbit).
        const list = groups.map((g: any) => ({ title: g.title as string, url: coverForGroup(g.id)! }));
        if (!ctrl.signal.aborted) setAlbums(list);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [mbid, name]);
  return albums;
}

/** Covers for the rest of the orbit: one per album of the songs found, newest first. */
export function otherCovers(songs: Song[], studio: { title: string; url: string }[]): string[] {
  const studioTitles = new Set(studio.map((a) => albumKey(a.title)));
  const seen = new Set<string>(studio.map((a) => a.url));
  const out: string[] = [];
  for (const s of [...songs].sort((x, y) => (y.year ?? 0) - (x.year ?? 0))) {
    const url = (s.coverUrl && !/dzcdn\.net/.test(s.coverUrl) ? s.coverUrl : undefined) ?? coverForGroup(s.album?.groupId);
    if (!url || (s.album && studioTitles.has(albumKey(s.album.title)))) continue;
    const k = s.album?.groupId ?? s.album?.title?.toLowerCase() ?? url;
    if (seen.has(k) || seen.has(url)) continue;
    seen.add(k);
    seen.add(url);
    out.push(url);
  }
  return out;
}
