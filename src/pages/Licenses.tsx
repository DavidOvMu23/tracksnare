/**
 * Licences of the open-source libraries bundled in the app (`#/licencias`). The list is made by
 * the build (vite.config.ts → third-party-licenses.json), so it always matches what is shipped.
 */
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n';

interface Lib {
  name: string;
  version: string;
  identifier?: string;
  text?: string;
}

export default function Licenses() {
  const es = useLang() === 'es';
  const [libs, setLibs] = useState<Lib[] | null | undefined>();
  useEffect(() => {
    document.title = es ? 'Licencias · Tracksnare' : 'Licenses · Tracksnare';
  }, [es]);
  useEffect(() => {
    fetch('/third-party-licenses.json')
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : null))
      .then((d) => setLibs(Array.isArray(d) ? d : null))
      .catch(() => setLibs(null));
  }, []);
  return (
    <main className="page wrap legal">
      <h1>{es ? 'Licencias' : 'Licenses'}</h1>
      <p>
        {es ? 'Tracksnare es código abierto con licencia MIT ' : 'Tracksnare is open source under the MIT license '}(
        <a href="https://github.com/DavidOvMu23/tracksnare" target="_blank" rel="noreferrer">github.com/DavidOvMu23/tracksnare</a>).{' '}
        {es ? 'Incluye estas librerías de código abierto, cada una con su licencia:' : 'It includes these open-source libraries, each under its own license:'}
      </p>
      {libs === undefined && <p className="legal-date">{es ? 'Cargando…' : 'Loading…'}</p>}
      {libs === null && <p>{es ? 'La lista no está disponible ahora mismo.' : 'The list is not available right now.'}</p>}
      {libs?.map((l) => (
        <details key={l.name} className="license">
          <summary>
            <strong>{l.name}</strong> {l.version}
            {l.identifier && <span className="badge">{l.identifier}</span>}
          </summary>
          {l.text ? <pre>{l.text}</pre> : <p>{l.identifier}</p>}
        </details>
      ))}
    </main>
  );
}
