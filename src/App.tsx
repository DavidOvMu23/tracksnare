/**
 * App shell: a tiny hash router. `#/artista/<mbid>` shows an artist's page (their discography,
 * found by `useResearch`), `#/legal` the legal notice and privacy policy, `#/licencias` the open-source licences, `#/fotos` the photo credits; anything else shows the home page. No router library is needed.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import Home from './pages/Home';
import Topbar from './components/Topbar';

// Loaded when first opened: the home page does not wait for them.
const Artist = lazy(() => import('./pages/Artist'));
const Legal = lazy(() => import('./pages/Legal'));
const Licenses = lazy(() => import('./pages/Licenses'));
const PhotoCredits = lazy(() => import('./pages/PhotoCredits'));

function route() {
  const m = location.hash.match(/^#\/artista\/([0-9a-f-]{36})/);
  // `?compartida`: from "Recently searched", that search opens at once (no level window).
  // `?guardada`: from "Your artists", the search saved in this browser opens at once.
  if (m) return { page: 'artist' as const, mbid: m[1], openShared: /[?&]compartida\b/.test(location.hash), openSaved: /[?&]guardada\b/.test(location.hash) };
  if (location.hash.startsWith('#/licencias')) return { page: 'licenses' as const };
  if (location.hash.startsWith('#/fotos')) return { page: 'photos' as const };
  return location.hash.startsWith('#/legal') ? { page: 'legal' as const } : { page: 'home' as const };
}

export default function App() {
  const [r, setR] = useState(route);
  // Searches saved here and not shared yet go up in the background, a few seconds after loading.
  useEffect(() => {
    const t = setTimeout(() => void import('./lib/sharedClient').then((m) => m.shareSaved()), 4000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    const on = () => {
      setR(route());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return (
    <>
      <Topbar showSearch={r.page !== 'home'} />
      <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
        {r.page === 'artist' ? <Artist key={r.mbid + (r.openShared ? '?compartida' : '') + (r.openSaved ? '?guardada' : '')} mbid={r.mbid} openShared={r.openShared} openSaved={r.openSaved} /> : r.page === 'legal' ? <Legal /> : r.page === 'licenses' ? <Licenses /> : r.page === 'photos' ? <PhotoCredits /> : <Home />}
      </Suspense>
      <div className="bottom-fade" aria-hidden="true" />
    </>
  );
}

export const openArtist = (mbid: string) => (location.hash = `#/artista/${mbid}`);
