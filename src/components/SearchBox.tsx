import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../lib/i18n';
import { searchArtists, type ArtistCandidate } from '../lib/sources';
import { artistPhoto } from '../lib/photo';
import { rememberPreview } from '../lib/preview';
import { Avatar } from './Cover';

/**
 * Artist search. The bar on the page is only a trigger: pressing it (or ⌘K / Ctrl+K, or "/")
 * opens the search in the middle of the screen over a blurred page, with suggestions as you
 * type (debounced to respect MusicBrainz' rate limit).
 */
export default function SearchBox({ compact = false, prefill }: { compact?: boolean; prefill?: { q: string; at: number } }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);

  const show = (q = '') => {
    setStart(q);
    setOpen(true);
  };

  // A name picked elsewhere on the page (the artist strip) opens the search with it typed in.
  useEffect(() => {
    if (prefill?.q) show(prefill.q);
  }, [prefill]);

  // Keyboard shortcut, only once per page (the compact bar owns it when both exist).
  useEffect(() => {
    if (!compact && document.querySelector('.topbar .search-trigger')) return;
    const k = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, [contenteditable]');
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        show();
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [compact]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`search search-trigger ${compact ? 'compact' : ''}`}
        onClick={() => show()}
        aria-haspopup="dialog"
        aria-label={t.searchLabel}
      >
        <Search size={compact ? 18 : 22} strokeWidth={2.4} />
        <span className="search-hint">{compact ? t.searchCompact : t.searchPlaceholder}</span>
        {!compact && <kbd className="search-kbd">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>}
      </button>
      {open &&
        createPortal(
          <Palette
            initial={start}
            onClose={() => {
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
            }}
          />,
          document.body,
        )}
    </>
  );
}

function Palette({ initial, onClose }: { initial: string; onClose: () => void }) {
  const t = useT();
  const [q, setQ] = useState(initial);
  const [items, setItems] = useState<ArtistCandidate[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [closing, setClosing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const close = () => {
    if (closing) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose();
    setClosing(true);
    setTimeout(onClose, 180);
  };

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    // The page behind stays where it is.
    const html = document.documentElement;
    const gap = innerWidth - html.clientWidth;
    const prev = [html.style.overflow, html.style.paddingRight];
    html.style.overflow = 'hidden';
    html.style.paddingRight = `${gap}px`;
    return () => {
      [html.style.overflow, html.style.paddingRight] = prev;
    };
  }, []);

  useEffect(() => {
    setDone(false);
    if (q.trim().length < 2) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await searchArtists(q.trim(), ctrl.signal);
        setItems(r);
        setActive(0);
        setDone(true);
        // Photos (Wikimedia Commons) for the first few, filled in as they arrive.
        r.filter((a) => a.type === 'Person' || a.type === 'Group').slice(0, 4).forEach((a) =>
          artistPhoto(a.mbid, ctrl.signal, true).then((ph) => {
            if (ph && !ctrl.signal.aborted) setItems((cur) => cur.map((c) => (c.mbid === a.mbid ? { ...c, image: ph.url, credit: ph.credit } : c)));
          }),
        );
      } catch {
        /* aborted or offline */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>('.suggestion.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (a: ArtistCandidate) => {
    rememberPreview(a.mbid, { name: a.name, image: a.image });
    onClose();
    location.hash = `#/artista/${a.mbid}`;
  };

  return (
    <div className={`palette-layer ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t.searchLabel}>
        <div className="palette-input">
          <Search size={24} strokeWidth={2.4} />
          <input
            ref={input}
            value={q}
            placeholder={t.searchPlaceholder}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, items.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter' && items[active]) go(items[active]);
              else if (e.key === 'Escape') close();
              else if (e.key === 'Tab') e.preventDefault(); // focus stays in the search
            }}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `opt-${items[active].mbid}` : undefined}
            aria-label={t.searchLabel}
            autoComplete="off"
            spellCheck={false}
          />
          {loading ? (
            <span className="spinner" style={{ width: 18, height: 18, borderWidth: 2 }} />
          ) : (
            q && (
              <button className="btn icon ghost small" style={{ width: 30, height: 30 }} onClick={() => (setQ(''), input.current?.focus())} aria-label={t.clear}>
                <X size={16} />
              </button>
            )
          )}
          <button className="palette-esc" onClick={close}>esc</button>
        </div>
        {items.length > 0 && (
          <div className="palette-list" id="palette-list" role="listbox" ref={list}>
            {items.map((a, i) => (
              <button
                key={a.mbid}
                id={`opt-${a.mbid}`}
                className={`suggestion ${i === active ? 'active' : ''}`}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => go(a)}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
              >
                <Avatar name={a.name} src={a.image} title={a.credit && `Photo: ${a.credit} (Wikimedia Commons)`} />
                <div>
                  <div className="name">{a.name}</div>
                  <div className="meta">{[a.disambiguation, a.type === 'Group' ? t.group : a.type === 'Person' ? t.artist : a.type, a.country, a.years].filter(Boolean).join(' · ')}</div>
                </div>
              </button>
            ))}
          </div>
        )}
        {done && !loading && items.length === 0 && <div className="palette-empty">{t.noResultsFor(q)}</div>}
      </div>
    </div>
  );
}
