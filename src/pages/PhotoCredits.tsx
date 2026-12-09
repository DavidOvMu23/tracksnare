/**
 * Photo credits (`#/fotos`): every artist photo this browser has shown, with its author, licence
 * and source on Wikimedia Commons. The strip and the cards only show it on hover, which phones
 * do not have; here it is always written out, as the photos' free licences ask.
 */
import { useEffect, useState } from 'react';
import { useLang } from '../lib/i18n';
import { shownPhotos, type Photo } from '../lib/photo';

const fileName = (page: string) => decodeURIComponent(page.split('/File:')[1] ?? '').replace(/_/g, ' ');

export default function PhotoCredits() {
  const es = useLang() === 'es';
  const [photos] = useState<Photo[]>(shownPhotos);
  useEffect(() => {
    document.title = es ? 'Créditos de fotos · Tracksnare' : 'Photo credits · Tracksnare';
  }, [es]);
  return (
    <main className="page wrap legal">
      <h1>{es ? 'Créditos de fotos' : 'Photo credits'}</h1>
      <p>
        {es
          ? 'Las fotos de artistas vienen de Wikimedia Commons, con licencias libres. Se muestran recortadas para encajar en círculos y tarjetas. Esta es la lista de las que has visto en Tracksnare, con su autor, su licencia y su página original:'
          : 'Artist photos come from Wikimedia Commons, under free licenses. They are shown cropped to fit circles and cards. These are the ones you have seen on Tracksnare, with their author, license and original page:'}
      </p>
      {photos.length === 0 && <p>{es ? 'Todavía no has visto ninguna foto.' : 'You have not seen any photo yet.'}</p>}
      <ul className="photo-credits">
        {photos.map((p) => (
          <li key={p.url}>
            <img src={p.url} alt="" loading="lazy" />
            <div>
              <a href={p.page} target="_blank" rel="noreferrer">{fileName(p.page) || 'Wikimedia Commons'}</a>
              <div className="legal-date">
                {p.author ?? p.credit}
                {p.licence && (
                  <>
                    {' · '}
                    {p.licenceUrl ? <a href={p.licenceUrl} target="_blank" rel="noreferrer license">{p.licence}</a> : p.licence}
                  </>
                )}
                {' · '}
                {es ? 'recortada' : 'cropped'}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
