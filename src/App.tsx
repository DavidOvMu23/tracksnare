/**
 * App shell: a tiny hash router. `#/artista/<mbid>` shows an artist's page (their discography,
 * found by `useResearch`), `#/legal` the legal notice and privacy policy, `#/licencias` the open-source licences, `#/fotos` the photo credits; anything else shows the home page. No router library is needed.
 */
import { useEffect, useState } from 'react';
import Artist from './pages/Artist';
import Home from './pages/Home';
import Legal from './pages/Legal';
import Licenses from './pages/Licenses';
import PhotoCredits from './pages/PhotoCredits';
import Topbar from './components/Topbar';

function route() {
  const m = location.hash.match(/^#\/artista\/([0-9a-f-]{36})/);
  if (m) return { page: 'artist' as const, mbid: m[1] };
  if (location.hash.startsWith('#/licencias')) return { page: 'licenses' as const };
  if (location.hash.startsWith('#/fotos')) return { page: 'photos' as const };
  return location.hash.startsWith('#/legal') ? { page: 'legal' as const } : { page: 'home' as const };
}

export default function App() {
  const [r, setR] = useState(route);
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
      {r.page === 'artist' ? <Artist key={r.mbid} mbid={r.mbid} /> : r.page === 'legal' ? <Legal /> : r.page === 'licenses' ? <Licenses /> : r.page === 'photos' ? <PhotoCredits /> : <Home />}
      <div className="bottom-fade" aria-hidden="true" />
    </>
  );
}

export const openArtist = (mbid: string) => (location.hash = `#/artista/${mbid}`);
