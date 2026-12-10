import { ArrowLeft, Check, Copy, Download, ExternalLink, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { download, fileSlug, partTitle, playlistCsv, playlistRows, playlistText, splitParts, type OrderBy, type PlaylistOrder } from '../lib/exporters';
import { onMyPlatforms, songMatches, VIEWS, type Filters, type View } from '../lib/filters';
import { loadResult, rememberArtist, saveResult, savedArtists } from '../lib/store';
import { research } from '../lib/research';
import { useArtistSearch } from '../lib/useArtistSearch';
import { loadShared, shareResult } from '../lib/sharedClient';
import { SHARED_FRESH_MS } from '../lib/shared';
import { redateSaved } from '../lib/merge';
import { useT, type Dict } from '../lib/i18n';
import { getDepth, getOrder, getPlatforms, setOrder } from '../lib/prefs';
import { appleOriginals, originalIsrcs } from '../lib/clean';
import { ACTIVE_PLATFORMS, bandOnly, PLATFORM_LABEL, type Platform, type ResearchResult, type Song } from '../lib/types';
import { PlatformLogo } from './PlatformLogo';
import { appleNow, appleTags, type AppleTags } from '../lib/apple';

/**
 * Three steps: what → where → how ("where" is skipped while Apple Music is the only platform).
 * The playlist is created by a free transfer service (Soundiiz: no total quota, 200 songs per
 * playlist), so nobody pays anything.
 */

const choices = (t: Dict, bands?: string[]): { id: Exclude<View, 'all'>; label: string; desc: string }[] => [
  { id: 'main', label: t.choiceMain, desc: t.choiceMainD },
  { id: 'featured', label: t.choiceFeat, desc: t.choiceFeatD },
  { id: 'production', label: t.choiceProd, desc: t.choiceProdD },
  { id: 'writing', label: t.choiceWriting, desc: t.choiceWritingD },
  { id: 'more', label: t.choiceMore, desc: t.choiceMoreD },
  // Only offered when there are such songs, and never picked by default.
  ...(bands ? [{ id: 'band' as const, label: t.choiceBand, desc: t.choiceBandD(bands.join(', ')) }] : []),
];

/** Another artist's songs for this playlist: the ones on the visitor's platforms, with ids of their own. */
const songsOf = (id: string, r: ResearchResult) => {
  const mineNow = getPlatforms();
  // Each search numbers its songs on its own: prefixed so two searches never share an id.
  return redateSaved(r.songs).filter((s) => onMyPlatforms(s, mineNow, r.checked)).map((s) => ({ ...s, id: `${id}:${s.id}` }));
};

interface OtherArtist {
  mbid: string;
  name: string;
  songs: Song[];
  /** Searched from here and still running: its songs join as they are confirmed. */
  searching?: boolean;
  failed?: boolean;
}


const SOUNDIIZ_LIMIT = 200;

export default function PlaylistWizard({ songs, artist, mbid, groups = [], initialView, onClose }: { songs: Song[]; artist: string; mbid?: string; groups?: string[]; initialView: View; onClose: () => void }) {
  const t = useT();
  // More artists in the same playlist (a singer and their band…): from the visitor's saved
  // searches, or searched from here. Their songs join these, with the same choices, and each
  // Apple Music track once.
  const [others, setOthers] = useState<OtherArtist[]>([]);
  const hasBandSongs = useMemo(() => [songs, ...others.map((o) => o.songs)].some((l) => l.some(bandOnly)), [songs, others]);
  const CHOICES = choices(t, hasBandSongs ? (groups.length ? groups : [t.viewBand.toLowerCase()]) : undefined);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const found = useArtistSearch(adding ? query : '');
  // Searches started here, cancelled when their artist is removed or the wizard closes.
  const searches = useRef(new Map<string, AbortController>());
  useEffect(() => () => searches.current.forEach((c) => c.abort()), []);
  const [saved, setSaved] = useState<{ mbid: string; name: string }[] | null>(null);
  useEffect(() => {
    if (!adding || saved) return;
    let gone = false;
    (async () => {
      const list: { mbid: string; name: string }[] = [];
      for (const id of await savedArtists()) {
        if (id === mbid) continue;
        const r = await loadResult(id);
        if (r?.finishedAt) list.push({ mbid: id, name: r.artist.name });
      }
      list.sort((a, b) => a.name.localeCompare(b.name));
      if (!gone) setSaved(list);
    })();
    return () => {
      gone = true;
    };
  }, [adding, saved, mbid]);
  const addArtist = async (id: string, name?: string) => {
    if (id === mbid || others.some((o) => o.mbid === id)) return;
    setAdding(false);
    setQuery('');
    const r = await loadResult(id);
    if (r?.finishedAt) {
      setOthers((o) => (o.some((x) => x.mbid === id) ? o : [...o, { mbid: id, name: r.artist.name, songs: songsOf(id, r) }]));
      return;
    }
    // Another visitor's search from this week: used at once.
    const other = await loadShared(id);
    if (other?.finishedAt && Date.now() - other.finishedAt < SHARED_FRESH_MS) {
      void saveResult(other);
      setOthers((o) => (o.some((x) => x.mbid === id) ? o : [...o, { mbid: id, name: other.artist.name, songs: songsOf(id, other) }]));
      return;
    }
    // Never searched (or left half-way): searched now, at the visitor's usual level, and saved
    // like any other search so their page opens at once later.
    setOthers((o) => (o.some((x) => x.mbid === id) ? o : [...o, { mbid: id, name: name ?? r?.artist.name ?? '…', songs: [], searching: true }]));
    const update = (patch: Partial<OtherArtist>) => setOthers((list) => list.map((o) => (o.mbid === id ? { ...o, ...patch } : o)));
    const c = new AbortController();
    searches.current.set(id, c);
    try {
      const final = await research(id, {
        signal: c.signal,
        depth: getDepth(),
        onProgress: () => {},
        onPartial: (p) => !c.signal.aborted && update({ name: p.artist.name, songs: songsOf(id, p) }),
      });
      await saveResult(final);
      void shareResult(final);
      const list = songsOf(id, final);
      rememberArtist({ mbid: id, name: final.artist.name, image: final.artist.image, songs: list.filter((s) => !bandOnly(s)).length });
      if (!c.signal.aborted) update({ name: final.artist.name, songs: list, searching: false });
    } catch {
      if (!c.signal.aborted) update({ searching: false, failed: true });
    } finally {
      searches.current.delete(id);
    }
  };
  const removeArtist = (id: string) => {
    searches.current.get(id)?.abort();
    setOthers((l) => l.filter((x) => x.mbid !== id));
  };
  const searching = others.some((o) => o.searching);
  const names = [artist, ...others.map((o) => o.name)];
  const artistsLabel = names.join(' + ');
  const [step, setStep] = useState(1);
  const [picked, setPicked] = useState<Set<Exclude<View, 'all'>>>(() =>
    new Set(initialView === 'all' ? ['main', 'featured'] : [initialView as Exclude<View, 'all'>]),
  );
  // On by default: live versions and remixes are part of the discography too.
  const [versions, setVersions] = useState(true);
  const [order, setOrderState] = useState<PlaylistOrder>(() => ({ ...getOrder(), seed: Math.floor(Math.random() * 1e9) }));
  const changeOrder = (o: PlaylistOrder) => { setOrderState(o); setOrder(o); };
  // The visitor's platforms (chosen on the home page) go first; with only one, step 2 is skipped.
  const [mine] = useState(getPlatforms);
  const [platform, setPlatform] = useState<Platform>(mine[0] ?? 'spotify');
  const [showAll, setShowAll] = useState(mine.length === 0);
  const offered = showAll ? [...mine, ...ACTIVE_PLATFORMS.filter((p) => !mine.includes(p))] : mine;
  const [copied, setCopied] = useState<number | null>(null);

  const defaultName = useMemo(() => {
    const labels = CHOICES.filter((c) => picked.has(c.id)).map((c) => c.label.toLowerCase());
    return `${artistsLabel} — ${CHOICES.every((c) => c.id === 'band' || picked.has(c.id)) ? t.everything : labels.join(t.joinAnd) || 'playlist'}`;
  }, [artistsLabel, picked, t]); // CHOICES derives from t
  const [name, setName] = useState('');
  const playlistName = name.trim() || defaultName;

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const roles = useMemo(() => VIEWS.filter((v) => picked.has(v.id as never)).flatMap((v) => v.roles), [picked]);
  const selected = useMemo(() => {
    const f: Filters = { view: 'all', query: '', sort: 'oldest', versions, minConfidence: 'low' };
    // Each artist's songs with the same choices; a track in two searches goes in once.
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const list of [songs, ...others.map((o) => o.songs)]) {
      for (const s of list) {
        if (!songMatches(s, f, roles)) continue;
        const k = s.apple?.url ?? s.id;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(s);
      }
    }
    return out;
  }, [songs, others, roles, versions]);
  // Apple Music's own spelling of each song, for the file the playlist service imports.
  const [tags, setTags] = useState<Map<string, AppleTags> | null>(null);
  const [orig, setOrig] = useState<Map<string, string>>(new Map());
  // Apple Music's release date for songs saved without a record date (they went to the end).
  const [dates, setDates] = useState<Map<string, string>>(new Map());
  // Songs whose Apple Music track no longer exists: left out of the file, and said.
  const [, setGone] = useState<Set<string>>(new Set());
  // Each song's place on its Apple Music record (same-date songs keep the record's order).
  const [pos, setPos] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (step !== 3) return;
    const ctrl = new AbortController();
    setTags(null);
    // Apple's track as it is now (length, date, still there), then the ISRC that fits that track.
    const none = { durationMs: new Map<string, number>(), date: new Map<string, string>(), gone: new Set<string>(), pos: new Map<string, number>() };
    // appleNow reads the exact track found by appleTags (a song saved with only its album link
    // had no track number, and its record went in alphabetical order).
    appleTags(selected, ctrl.signal)
      .then(async (m) => {
        const exact = selected.map((s) => {
          const url = m.get(s.id)?.url;
          return url && s.apple && !/[?&]i=/.test(s.apple.url) ? { ...s, apple: { ...s.apple, url } } : url && !s.apple ? { ...s, apple: { url } as Song['apple'] } : s;
        });
        const now = await appleNow(exact, ctrl.signal).catch((e) => (ctrl.signal.aborted ? Promise.reject(e) : none));
        const o = await originalIsrcs(selected, ctrl.signal, undefined, now.durationMs).catch((e) => (ctrl.signal.aborted ? Promise.reject(e) : new Map<string, string>()));
        // Where we only know Apple's clean copy, check whether the original is there too.
        return [await appleOriginals(selected, m, o, ctrl.signal), o, now] as const;
      })
      .then(([m, o, now]) => {
        if (ctrl.signal.aborted) return;
        setOrig(o);
        setDates(now.date);
        setPos(now.pos);
        setGone(now.gone);
        // Gone tracks are skipped by the file like the ones only sold on iTunes.
        for (const id of now.gone) {
          const tag = m.get(id);
          // Apple's flags are not always right: keep the song, without the old track ID, so Soundiiz looks it up by name.
          if (tag) m.set(id, { ...tag, url: '' });
        }
        setTags(m);
      })
      .catch(() => !ctrl.signal.aborted && setTags(new Map()));
    return () => ctrl.abort();
  }, [step, selected]);
  const ready = !!tags;
  // Songs that go with our spelling (Apple Music's could not be found): said, never hidden.
  const untaggedSongs = tags ? selected.filter((s) => !tags.has(s.id)) : [];
  const untagged = untaggedSongs.length;
  const rows = useMemo(
    () =>
      playlistRows(
        selected.map((s) => {
          const d = dates.get(s.id);
          return { ...s, trackPos: pos.get(s.id), ...(orig.has(s.id) && { originalIsrc: orig.get(s.id) }), ...(d && { date: d, year: Number(d.slice(0, 4)) }) };
        }),
        order,
        tags ?? undefined,
      ),
    [selected, orig, dates, pos, order, tags],
  );
  const parts = useMemo(() => splitParts(rows, SOUNDIIZ_LIMIT), [rows]);
  const behindTheScenes = picked.has('production') || picked.has('writing') || picked.has('more');
  const faithful = picked.size === 2 && picked.has('main') && picked.has('featured');
  const platformLabel = PLATFORM_LABEL[platform];

  const toggle = (id: Exclude<View, 'all'>) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="modal" role="dialog" aria-label={t.wizardLabel}>
        <button className="close" onClick={onClose} aria-label={t.close}><X size={18} /></button>
        <div className="steps">{(ACTIVE_PLATFORMS.length > 1 ? [1, 2, 3] : [1, 3]).map((i) => <span key={i} className={i <= step ? 'on' : ''} />)}</div>

        {step === 1 && (
          <>
            <h2>{t.whatSongs}</h2>
            <p className="lead">{t.whatSongsLead}</p>
            <div className="options">
              {CHOICES.map((c) => (
                <button key={c.id} className={`option ${picked.has(c.id) ? 'on' : ''}`} onClick={() => toggle(c.id)}>
                  <div className="t">{c.label}<span className="check">{picked.has(c.id) && <Check size={14} strokeWidth={3} />}</span></div>
                  <div className="d">{c.desc}</div>
                </button>
              ))}
            </div>
            {/* Their songs + collaborations = only songs where the artist is heard. */}
            {faithful ? (
              <p className="faithful on"><Check size={14} strokeWidth={3} />{t.faithfulOn(names.join(t.joinAnd))}</p>
            ) : (
              <p className="faithful">
                {t.faithfulOff(t.choiceMain, t.choiceFeat)}{' '}
                <button className="linkish" onClick={() => setPicked(new Set(['main', 'featured']))}>{t.faithfulUse}</button>
              </p>
            )}
            <label className="field">{t.artistsInPlaylist}</label>
            <div className="artist-chips">
              <span className="artist-chip">{artist}</span>
              {others.map((o) => (
                <span key={o.mbid} className={`artist-chip ${o.failed ? 'failed' : ''}`} title={o.failed ? t.artistSearchFailed : undefined}>
                  {o.searching && <span className="spinner" aria-hidden="true" style={{ width: 12, height: 12, borderWidth: 2 }} />}
                  {o.name}
                  {(o.searching || o.failed) && <span className="chip-count">{o.failed ? t.artistSearchFailedShort : t.nSongs(o.songs.length)}</span>}
                  <button aria-label={t.removeArtist(o.name)} onClick={() => removeArtist(o.mbid)}><X size={13} strokeWidth={2.6} /></button>
                </span>
              ))}
              <button className="artist-chip add" aria-expanded={adding} onClick={() => setAdding((a) => !a)}><Plus size={14} strokeWidth={2.6} />{t.addArtist}</button>
            </div>
            {adding && (
              <div className="artist-pick">
                <div className="search compact artist-find">
                  <Search size={16} />
                  <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.findArtist} aria-label={t.findArtist} autoComplete="off" spellCheck={false} />
                  {found.loading && <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />}
                </div>
                {query.trim().length >= 2 && (
                  <div className="artist-chips artist-found">
                    {found.items.filter((x) => x.mbid !== mbid && !others.some((o) => o.mbid === x.mbid)).map((x) => (
                      <button key={x.mbid} className="artist-chip add" onClick={() => void addArtist(x.mbid, x.name)}>
                        {x.name}
                        {(x.disambiguation || x.country) && <span className="chip-count">{x.disambiguation || x.country}</span>}
                      </button>
                    ))}
                    {found.done && !found.loading && found.items.length === 0 && <p className="faithful">{t.noResultsFor(query.trim())}</p>}
                  </div>
                )}
                {query.trim().length < 2 && (saved === null ? (
                  <p className="faithful">{t.preparingList}</p>
                ) : saved.filter((x) => !others.some((o) => o.mbid === x.mbid)).length ? (
                  <div className="artist-chips">
                    {saved.filter((x) => !others.some((o) => o.mbid === x.mbid)).map((x) => (
                      <button key={x.mbid} className="artist-chip add" onClick={() => void addArtist(x.mbid)}>{x.name}</button>
                    ))}
                  </div>
                ) : null)}
                <p className="faithful">{t.addArtistHint}</p>
              </div>
            )}
            {searching && <p className="faithful">{t.artistSearching}</p>}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <label className="toggle"><input type="checkbox" checked={versions} onChange={(e) => setVersions(e.target.checked)} /><span className="sw" />{t.includeVersions}</label>
            </div>
            <label className="field">{t.orderLabel}</label>
            <div className="seg" role="group" aria-label={t.orderLabel}>
              {(['date', 'title', 'album', 'artist', 'duration', 'random'] as OrderBy[]).map((by) => (
                <button key={by} className={order.by === by ? 'on' : ''} aria-pressed={order.by === by}
                  onClick={() => order.by !== by && changeOrder({ by, desc: false, seed: order.seed })}>
                  {t.orderBy[by]}
                </button>
              ))}
            </div>
            <div className="seg sub" role="group" aria-label={t.orderDir}>
              {order.by === 'random' ? (
                <button onClick={() => setOrderState({ ...order, seed: Math.floor(Math.random() * 1e9) })}>{t.reshuffle}</button>
              ) : (
                [false, true].map((desc) => (
                  <button key={String(desc)} className={order.desc === desc ? 'on' : ''} aria-pressed={order.desc === desc} onClick={() => changeOrder({ ...order, desc })}>
                    {t.orderDirs[order.by][desc ? 1 : 0]}
                  </button>
                ))
              )}
            </div>
            <label className="field" htmlFor="pl-name">{t.name}</label>
            <input id="pl-name" className="input" placeholder={defaultName} value={name} onChange={(e) => setName(e.target.value)} maxLength={90} />
            <div className="summary"><b>{rows.length}</b> {t.songsWord}</div>
            {behindTheScenes && <div className="note warn">{t.behindTheScenes}</div>}
            <div className="modal-actions">
              <span />
              <button className="btn primary" disabled={!rows.length || searching} title={searching ? t.artistSearching : undefined} onClick={() => setStep(mine.length === 1 ? 3 : 2)}>{mine.length === 1 ? t.createIn(PLATFORM_LABEL[mine[0]]) : t.next}</button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2>{t.whereTo}</h2>
            <p className="lead">{t.nSongs(rows.length)} · «{playlistName}»</p>
            <div className="platforms">
              {offered.map((p) => (
                <button key={p} className="platform" onClick={() => { setPlatform(p); setStep(3); }}>
                  <PlatformLogo p={p} size={52} />
                  {PLATFORM_LABEL[p]}
                </button>
              ))}
            </div>
            {!showAll && mine.length < ACTIVE_PLATFORMS.length && <button className="linkbtn" style={{ marginTop: 14 }} onClick={() => setShowAll(true)}>{t.otherPlatform}</button>}
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => setStep(1)}><ArrowLeft size={16} /> {t.back}</button>
              <span />
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2>{t.createItIn(platformLabel)}</h2>
            <p className="lead">{t.soundiizLead}</p>
            <ol className="howto">
              <li>
                <div>
                  <b>{t.downloadParts(parts.length)}</b>
                  {parts.length > 1 && <div className="note" style={{ marginTop: 6 }}>{t.splitNote(SOUNDIIZ_LIMIT)}</div>}
                  {!tags && <div className="note" style={{ marginTop: 6 }}>{t.preparingList}</div>}
                  {tags && untagged > 0 && (
                    <div className="note" style={{ marginTop: 6 }}>
                      {t.appleNamesMissing(untagged)}
                      <ul className="untagged">
                        {untaggedSongs.slice(0, 12).map((s) => (
                          <li key={s.id}>
                            {s.title} — {s.artistCredit || s.mainArtists.join(', ')}
                          </li>
                        ))}
                        {untagged > 12 && <li>…</li>}
                      </ul>
                    </div>
                  )}
                  <div className="parts">
                    {parts.map((p, i) => (
                      <div key={i} className="part">
                        <span className="grow">{parts.length > 1 ? `${t.part(i + 1)} · ` : ''}{t.nSongs(p.length)}</span>
                        <button className="btn small" disabled={!ready} title={ready ? undefined : t.preparingList} onClick={() => download(`${fileSlug(partTitle(playlistName, i, parts.length))}.csv`, playlistCsv(p, partTitle(playlistName, i, parts.length)), 'text/csv;charset=utf-8')}>
                          <Download size={14} /> CSV
                        </button>
                        <button className="btn small ghost" disabled={!ready} onClick={async () => { await navigator.clipboard.writeText(playlistText(p)); setCopied(i); setTimeout(() => setCopied(null), 2000); }}>
                          {copied === i ? <Check size={14} /> : <Copy size={14} />} {copied === i ? t.copied : t.text}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </li>
              <li>
                <div>
                  <b>{t.openSoundiiz}</b> {t.openSoundiizRest}
                  {/* Their app's sign-in, which leads into the app; Soundiiz publishes no direct
                      address for its import page. */}
                  <div style={{ marginTop: 10 }}><a className="btn primary soundiiz-btn" href="https://soundiiz.com/webapp" target="_blank" rel="noreferrer">{t.openSoundiizBtn} <ExternalLink size={15} /></a></div>
                </div>
              </li>
              <li><div>{t.step3a} <b>{t.importPlaylist}</b> → <b>{t.fromFile}</b> {t.step3b}</div></li>
              <li><div>{t.step4a} <b>{platformLabel}</b> {t.step4b}</div></li>
            </ol>
            <div className="note">
              {t.tmmNote}
            </div>
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => setStep(showAll || mine.length !== 1 ? 2 : 1)}><ArrowLeft size={16} /> {t.back}</button>
              {mine.length === 1 && ACTIVE_PLATFORMS.length > 1 && <button className="linkbtn" onClick={() => { setShowAll(true); setStep(2); }}>{t.otherPlatform}</button>}
              <button className="btn" onClick={onClose}>{t.done}</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
