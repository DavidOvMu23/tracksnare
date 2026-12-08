/** Top bar: logo, search box (on artist pages) and the ES/EN language switch. */
import { setLang, useLang, useT, type Lang } from '../lib/i18n';
import SearchBox from './SearchBox';

function LangSwitch() {
  const lang = useLang();
  const t = useT();
  return (
    <div className="lang-switch" role="group" aria-label={t.language}>
      {(['es', 'en'] as Lang[]).map((l) => (
        <button key={l} type="button" className={lang === l ? 'on' : ''} aria-pressed={lang === l} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export default function Topbar({ showSearch }: { showSearch: boolean }) {
  return (
    <header className="topbar">
      <a className="brand" href="#/">
        <Logo />
        <span className="brand-name">tracksnare</span>
      </a>
      {showSearch && <div className="search-wrap"><SearchBox compact /></div>}
      <LangSwitch />
    </header>
  );
}

/** The mark: an open ring (the snare) catching a sound wave. Same drawing as public/favicon.svg. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#c8ff3d" />
      <circle cx="16" cy="16" r="10" fill="none" stroke="#0c1002" strokeWidth="2.8" strokeLinecap="round" strokeDasharray="46 17" transform="rotate(-60 16 16)" />
      <rect x="10.1" y="12.5" width="2.8" height="7" rx="1.4" fill="#0c1002" />
      <rect x="14.6" y="9" width="2.8" height="14" rx="1.4" fill="#0c1002" />
      <rect x="19.1" y="11" width="2.8" height="10" rx="1.4" fill="#0c1002" />
    </svg>
  );
}
