/**
 * App shell: a tiny hash router. `#/artista/<mbid>` shows an artist's page (their discography,
 * found by `useResearch`); anything else shows the home page. No router library is needed.
 */
import { useEffect, useState } from 'react';
import Artist from './pages/Artist';
import Home from './pages/Home';
import Topbar from './components/Topbar';

function route() {
  const m = location.hash.match(/^#\/artista\/([0-9a-f-]{36})/);
  return m ? { page: 'artist' as const, mbid: m[1] } : { page: 'home' as const };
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
      {r.page === 'artist' ? <Artist key={r.mbid} mbid={r.mbid} /> : <Home />}
      <div className="bottom-fade" aria-hidden="true" />
    </>
  );
}

export const openArtist = (mbid: string) => (location.hash = `#/artista/${mbid}`);
