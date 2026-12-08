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

/** The mark: two jaws closing on a record (the snare catching a track). Same drawing as public/favicon.svg. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <g fill="#f4f4f0">
        <path d="M472 40L472 160L256 160A96 96 0 0 0 190.3 326L40 292L40 256A216 216 0 0 1 256 40Z" />
        <path d="M40 472L40 352L256 352A96 96 0 0 0 321.7 186L472 220L472 256A216 216 0 0 1 256 472Z" />
      </g>
      <circle cx="256" cy="256" r="72" fill="#c8ff3d" />
      <path fill="#0c1002" fillRule="evenodd" d="M206 256A50 50 0 1 1 306 256A50 50 0 1 1 206 256ZM215 256A41 41 0 1 0 297 256A41 41 0 1 0 215 256Z" />
      <circle cx="256" cy="256" r="11" fill="#0c1002" />
    </svg>
  );
}
