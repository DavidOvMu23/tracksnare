import { ArrowLeft, Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { download, fileSlug, partTitle, playlistCsv, playlistRows, playlistText, splitParts, type OrderBy, type PlaylistOrder } from '../lib/exporters';
import { oneEach, songMatches, VIEWS, type Filters, type View } from '../lib/filters';
import { useT, type Dict } from '../lib/i18n';
import { getOrder, getPlatforms, setOrder } from '../lib/prefs';
import { appleOriginals, originalIsrcs } from '../lib/clean';
import { ACTIVE_PLATFORMS, bandOnly, PLATFORM_LABEL, type Platform, type Song } from '../lib/types';
import { PlatformLogo } from './PlatformLogo';
import { appleNow, appleTags, type AppleTags } from '../lib/apple';

/**
 * Three steps: what → where → how ("where" is skipped while Apple Music is the only platform).
 * The playlist is created by a free transfer service (Soundiiz: no total quota, 200 songs per
 * playlist), so nobody pays anything.
 */

const choices = (t: Dict, bands?: string[], memberOnly = false): { id: Exclude<View, 'all'>; label: string; desc: string }[] => [
  { id: 'main', label: t.choiceMain, desc: t.choiceMainD },
  { id: 'featured', label: t.choiceFeat, desc: t.choiceFeatD },
  { id: 'production', label: t.choiceProd, desc: t.choiceProdD },
  { id: 'writing', label: t.choiceWriting, desc: t.choiceWritingD },
  { id: 'more', label: t.choiceMore, desc: t.choiceMoreD },
  // Only offered when the search included the artist's bands, or when they sing on their bands' songs.
  ...(bands ? [{ id: 'band' as const, label: t.choiceBand, desc: memberOnly ? t.choiceBandMemberD : t.choiceBandD(bands.join(', ')) }] : []),
];

const SOUNDIIZ_LIMIT = 200;

export default function PlaylistWizard({ songs, artist, groups = [], initialView, onClose }: { songs: Song[]; artist: string; groups?: string[]; initialView: View; onClose: () => void }) {
  const t = useT();
  // Songs of their bands: ones they are not credited on (added bands), or ones they sing as a member.
  const hasBandSongs = useMemo(() => songs.some((s) => bandOnly(s) || s.roles.includes('group')), [songs]);
  const CHOICES = choices(t, hasBandSongs ? (groups.length ? groups : [t.viewBand.toLowerCase()]) : undefined, !songs.some(bandOnly));
  const names = [artist];
  const artistsLabel = artist;
  const [step, setStep] = useState(1);
  // The songs where the artist is heard: the page's "All" (the same count).
  const HEARD: Exclude<View, 'all'>[] = ['main', 'featured', ...(hasBandSongs ? (['band'] as const) : [])];
  // From "All", what it shows; from a tab, that tab.
  const [picked, setPicked] = useState<Set<Exclude<View, 'all'>>>(() =>
    new Set(initialView === 'all' ? HEARD : [initialView as Exclude<View, 'all'>]),
  );
  // Off by default: each song once, in its original recording (not also live, instrumental…).
  const [versions, setVersions] = useState(false);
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
    // Each Apple Music track once.
    const seen = new Set<string>();
    const matched = songs.filter((s) => songMatches(s, f, roles));
    return (versions ? matched : oneEach(matched)).filter((s) => {
      const k = s.apple?.url ?? s.id;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [songs, roles, versions]);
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
  const [rows, leftOut] = useMemo(() => {
    const out: { song: Song; why: 'unplayable' | 'same'; as?: string }[] = [];
    const r = playlistRows(
        selected.map((s) => {
          const d = dates.get(s.id);
          return { ...s, trackPos: pos.get(s.id), ...(orig.has(s.id) && { originalIsrc: orig.get(s.id) }), ...(d && { date: d, year: Number(d.slice(0, 4)) }) };
        }),
      order,
      tags ?? undefined,
      out,
    );
    return [r, out] as const;
  }, [selected, orig, dates, pos, order, tags]);
  const parts = useMemo(() => splitParts(rows, SOUNDIIZ_LIMIT), [rows]);
  const behindTheScenes = picked.has('production') || picked.has('writing') || picked.has('more');
  const faithful = picked.size === HEARD.length && HEARD.every((v) => picked.has(v));
  const heardLabels = CHOICES.filter((c) => HEARD.includes(c.id)).map((c) => `«${c.label}»`).join(' + ');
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
                {t.faithfulOff(heardLabels)}{' '}
                <button className="linkish" onClick={() => setPicked(new Set(HEARD))}>{t.faithfulUse}</button>
              </p>
            )}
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
              <button className="btn primary" disabled={!rows.length} onClick={() => setStep(mine.length === 1 ? 3 : 2)}>{mine.length === 1 ? t.createIn(PLATFORM_LABEL[mine[0]]) : t.next}</button>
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
                  {tags && leftOut.length > 0 && (
                    <div className="note" style={{ marginTop: 6 }}>
                      {t.leftOutOfFile(leftOut.length)}
                      <ul className="untagged">
                        {leftOut.slice(0, 12).map(({ song: s, why, as }) => (
                          <li key={s.id}>
                            {s.title} — {s.artistCredit || s.mainArtists.join(', ')}: {why === 'unplayable' ? t.leftOutUnplayable : t.leftOutSame(as ?? '')}
                          </li>
                        ))}
                        {leftOut.length > 12 && <li>…</li>}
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
