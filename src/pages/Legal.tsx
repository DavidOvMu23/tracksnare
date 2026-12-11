/** Legal notice and privacy policy (`#/legal`), in the visitor's language. */
import { useEffect } from 'react';
import { useLang } from '../lib/i18n';

const OWNER = 'David O';
const EMAIL = 'hello@dev-id.dev';
const UPDATED = '2026-12-11';

const mail = <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;
const ext = (href: string, label: string) => <a href={href} target="_blank" rel="noreferrer">{label}</a>;

const services = (
  <ul>
    <li>{ext('https://musicbrainz.org', 'MusicBrainz')} — MetaBrainz Foundation, USA ({ext('https://metabrainz.org/privacy', 'privacy')})</li>
    <li>{ext('https://www.deezer.com', 'Deezer')} — France: song data ({ext('https://www.deezer.com/legal/personal-datas', 'privacy')})</li>
    <li>{ext('https://www.apple.com/apple-music/', 'Apple / iTunes Search')} — USA: data, covers, previews and the weekly chart ({ext('https://www.apple.com/legal/privacy/', 'privacy')})</li>
    <li>{ext('https://coverartarchive.org', 'Cover Art Archive')} / Internet Archive — USA: covers ({ext('https://archive.org/about/terms', 'terms')})</li>
    <li>{ext('https://www.wikidata.org', 'Wikidata')} / {ext('https://commons.wikimedia.org', 'Wikimedia Commons')} — USA: artist photos ({ext('https://foundation.wikimedia.org/wiki/Policy:Privacy_policy', 'privacy')})</li>
    <li>{ext('https://www.cloudflare.com/privacypolicy/', 'Cloudflare')} — USA: hosting ({ext('https://www.cloudflare.com/dpa/', 'DPA')})</li>
  </ul>
);

function Es() {
  return (
    <>
      <h1>Aviso legal y privacidad</h1>
      <p className="legal-date">Última actualización: {UPDATED}</p>
      <h2>Quién está detrás</h2>
      <p>Tracksnare es un proyecto personal, gratuito y de código abierto, sin ánimo de lucro, sin publicidad y sin cuentas de usuario. Responsable: {OWNER}. Contacto: {mail}.</p>
      <h2>Qué datos se tratan</h2>
      <p>Tracksnare no guarda datos personales en ningún servidor propio. Tus preferencias (idioma, nivel de búsqueda, plataformas, orden de la playlist, artistas recientes), qué búsquedas guardadas ya se compartieron y qué foto corresponde a cada artista se guardan solo en tu navegador (localStorage e IndexedDB) y puedes borrarlos cuando quieras desde los ajustes del navegador. No se usan cookies ni herramientas de analítica.</p>
      <p>Búsquedas compartidas: cuando terminas de buscar a un artista (y también con las búsquedas que ya tenías guardadas en el navegador, de los últimos 90 días), el resultado (solo datos musicales: canciones, créditos, discos y enlaces, sin nada sobre ti) se guarda en el servidor de Tracksnare en Cloudflare para que el siguiente visitante lo vea al instante, y el artista aparece en la lista pública «Buscados recientemente», sin decir quién lo buscó. Antes de guardarla, el servidor de Tracksnare comprueba el artista y una muestra de sus canciones en MusicBrainz y Apple Music (les envía solo datos de canciones y artistas, nada sobre ti). Cada búsqueda compartida se borra a los 90 días de hacerse la búsqueda que contiene. Para limitar abusos se cuentan las subidas de cada dirección IP durante un día. La IP no se guarda tal cual: se seudonimiza con una clave secreta aleatoria que cambia cada día (HMAC), y la clave y los recuentos se borran a los 2 días; borrada la clave, ya no se puede saber a qué IP correspondía un recuento.</p>
      <h2>Servicios con los que habla tu navegador</h2>
      <p>Para encontrar canciones, tu navegador consulta directamente a estos servicios, que reciben tu dirección IP y el artista o la canción buscados, como en cualquier web que los use:</p>
      {services}
      <p>Las consultas a MusicBrainz, Genius y Discogs, y la lista de artistas del momento de Apple Music, pasan por un pequeño servidor de Tracksnare en Cloudflare, que añade las claves de acceso y guarda en caché las respuestas públicas (datos de canciones y artistas) para compartirlas entre visitantes. Si ese servidor falla, tu navegador consulta MusicBrainz directamente. No guarda registros propios de quién consulta. Para evitar abusos de sus claves, cuenta las consultas a Genius y Discogs de cada dirección IP por minuto; esa cuenta solo está en la memoria del servidor de Cloudflare que responde (nunca se escribe en ningún sitio) y desaparece con él. La web está alojada en Cloudflare Pages.</p>
      <p>Tracksnare decide que tu navegador haga esas consultas, así que es corresponsable solo de ese envío; lo que cada servicio haga después con los datos es responsabilidad suya. Algunos están en Estados Unidos: Apple y Cloudflare están adheridos al Marco de Privacidad de Datos UE-EE. UU.; en los demás, la transferencia es necesaria para prestarte el servicio que pides (art. 49.1.b RGPD). Cloudflare, como proveedor de alojamiento, trata los datos técnicos de conexión según su acuerdo de tratamiento de datos.</p>
      <p>Base legal: el interés legítimo en prestarte el servicio que pides (art. 6.1.f RGPD). No se ceden datos a terceros salvo los servicios citados, necesarios para la búsqueda. Lo guardado en tu navegador se usa solo para funciones que tú pides (idioma, preferencias, búsquedas guardadas y caché), por lo que no requiere consentimiento (art. 22.2 LSSI).</p>
      <h2>Condiciones de uso</h2>
      <p>Tracksnare es gratuito y se ofrece tal cual, sin garantías: los resultados vienen de fuentes externas y pueden contener errores o faltar canciones. Úsalo solo para fines personales y no comerciales. Los avances de 30 s son por cortesía de iTunes y se reproducen sin descargarse.</p>
      <p>La playlist se crea en tu navegador y se descarga en tu dispositivo. Si decides subirla a {ext('https://soundiiz.com', 'Soundiiz')} para pasarla a Apple Music, lo haces tú, con tu cuenta y según sus condiciones; Tracksnare no le envía nada ni ve tus cuentas de Soundiiz o Apple Music.</p>
      <h2>Tus derechos</h2>
      <p>Puedes ejercer tus derechos de acceso, rectificación, supresión, limitación del tratamiento y oposición (artículos 15 a 21 del RGPD) escribiendo a {mail}. Tracksnare no tiene cuentas ni sabe quién eres: para encontrar lo que corresponde a tu dirección IP tendrás que indicárnosla.</p>
      <p><strong>Derecho de oposición.</strong> Tu dirección IP se trata por interés legítimo, para evitar abusos, en dos casos: el recuento diario de las búsquedas que subes y el límite por minuto de consultas a Genius y Discogs a través de nuestro servidor. Puedes oponerte a ese tratamiento en cualquier momento, por motivos relacionados con tu situación particular, escribiendo a {mail}.</p>
      <p>Plazos de conservación: el recuento de subidas y la clave con la que se seudonimiza tu IP, 2 días; el límite por minuto, solo en la memoria del servidor que responde; las búsquedas compartidas, 90 días desde que se hicieron; lo guardado en tu navegador, hasta que lo borres.</p>
      <p>Si crees que no se respetan tus derechos, puedes reclamar ante la {ext('https://www.aepd.es', 'Agencia Española de Protección de Datos')}.</p>
      <h2>Contenido y marcas</h2>
      <p>Los datos musicales vienen de MusicBrainz, Deezer, Apple Music, Genius y Discogs. Las portadas, los nombres y los logos pertenecen a sus dueños y se muestran solo para identificar cada canción y enlazar a ella. Apple y Apple Music son marcas de Apple Inc., registradas en EE. UU. y otros países. Tracksnare no está afiliado a Apple, Deezer, Genius, MusicBrainz, Discogs ni Soundiiz. La lista que muestra puede no estar completa.</p>
      <p>Los créditos marcados como «Datos de Discogs» vienen de su API y no se muestran pasadas 6 horas desde que se obtuvieron. This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.</p>
      <p>Las fotos de artistas vienen de Wikimedia Commons y se muestran recortadas; cada una indica su autor y su licencia, y todas están en <a href="#/fotos">Créditos de fotos</a>.</p>
      <p>El código es abierto, con licencia MIT: {ext('https://github.com/DavidOvMu23/tracksnare', 'github.com/DavidOvMu23/tracksnare')}. Licencias de las librerías usadas: <a href="#/licencias">Licencias</a>.</p>
    </>
  );
}

function En() {
  return (
    <>
      <h1>Legal notice and privacy</h1>
      <p className="legal-date">Last updated: {UPDATED}</p>
      <h2>Who runs it</h2>
      <p>Tracksnare is a personal, free, open-source, non-profit project, with no ads and no user accounts. Run by {OWNER}. Contact: {mail}.</p>
      <h2>What data is handled</h2>
      <p>Tracksnare stores no personal data on any server of its own. Your preferences (language, search depth, platforms, playlist order, recent artists), which of your saved searches were already shared and which photo belongs to each artist are kept only in your browser (localStorage and IndexedDB), and you can delete them at any time from your browser settings. No cookies or analytics are used.</p>
      <p>Shared searches: when you finish searching an artist (and also for the searches already saved in your browser, from the last 90 days), the result (music data only: songs, credits, records and links, nothing about you) is stored on Tracksnare's server on Cloudflare so the next visitor sees it at once, and the artist appears in the public “Recently searched” list, without saying who searched it. Before keeping it, Tracksnare's server checks the artist and a sample of its songs on MusicBrainz and Apple Music (it sends them song and artist data only, nothing about you). Each shared search is deleted 90 days after the search it holds was made. To limit abuse, uploads are counted per IP address for a day. The IP is not stored as it is: it is pseudonymised with a random secret key that changes every day (HMAC), and the key and the counts are deleted after 2 days; once the key is gone, nobody can tell which IP a count belonged to.</p>
      <h2>Services your browser talks to</h2>
      <p>To find songs, your browser asks these services directly. They receive your IP address and the artist or song being looked up, as with any website that uses them:</p>
      {services}
      <p>Requests to MusicBrainz, Genius and Discogs, and the Apple Music trending-artists chart, go through a small Tracksnare server on Cloudflare, which adds the access keys and caches the public answers (song and artist data) to share them between visitors. If that server fails, your browser asks MusicBrainz directly. It keeps no logs of its own about who asks. To keep its keys from being abused, it counts the Genius and Discogs requests of each IP address per minute; the count is only held in the memory of the Cloudflare server that answers (it is never written anywhere) and goes away with it. The site is hosted on Cloudflare Pages.</p>
      <p>Tracksnare decides that your browser makes those requests, so it is joint controller only for that transmission; what each service does with the data afterwards is its own responsibility. Some are in the United States: Apple and Cloudflare are certified under the EU-U.S. Data Privacy Framework; for the others the transfer is necessary to provide the service you ask for (GDPR art. 49(1)(b)). Cloudflare, as host, processes technical connection data under its data processing addendum.</p>
      <p>Legal basis: legitimate interest in providing the service you ask for (GDPR art. 6(1)(f)). No data is shared with third parties other than the services listed, which the search needs. What is kept in your browser is used only for features you ask for (language, preferences, saved searches and cache), so it needs no consent (ePrivacy art. 5(3)).</p>
      <h2>Terms of use</h2>
      <p>Tracksnare is free and provided as is, without warranty: results come from external sources and may contain mistakes or miss songs. Use it for personal, non-commercial purposes only. 30-second previews are courtesy of iTunes and are streamed, not downloaded.</p>
      <p>The playlist is created in your browser and downloaded to your device. If you choose to upload it to {ext('https://soundiiz.com', 'Soundiiz')} to move it into Apple Music, you do so yourself, with your account and under their terms; Tracksnare sends them nothing and never sees your Soundiiz or Apple Music accounts.</p>
      <h2>Your rights</h2>
      <p>You can exercise your rights of access, rectification, erasure, restriction of processing and objection (GDPR articles 15 to 21) by writing to {mail}. Tracksnare has no accounts and does not know who you are: to find what belongs to your IP address, you will need to tell us that address.</p>
      <p><strong>Right to object.</strong> Your IP address is processed on the basis of legitimate interest, to prevent abuse, in two cases: the daily count of the searches you upload, and the per-minute limit of requests to Genius and Discogs through our server. You can object to that processing at any time, on grounds relating to your particular situation, by writing to {mail}.</p>
      <p>How long data is kept: the upload count and the key that pseudonymises your IP, 2 days; the per-minute limit, only in the memory of the server that answers; shared searches, 90 days from when they were made; what is stored in your browser, until you delete it.</p>
      <p>If you think your rights are not respected, you can complain to your data protection authority (in Spain, the {ext('https://www.aepd.es', 'AEPD')}).</p>
      <h2>Content and trademarks</h2>
      <p>Music data comes from MusicBrainz, Deezer, Apple Music, Genius and Discogs. Covers, names and logos belong to their owners and are shown only to identify each song and link to it. Apple and Apple Music are trademarks of Apple Inc., registered in the U.S. and other countries. Tracksnare is not affiliated with Apple, Deezer, Genius, MusicBrainz, Discogs or Soundiiz. The list it shows may not be complete.</p>
      <p>Credits marked “Data provided by Discogs” come from its API and are not shown more than 6 hours after they were fetched. This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.</p>
      <p>Artist photos come from Wikimedia Commons and are shown cropped; each one states its author and license, and all are listed in <a href="#/fotos">Photo credits</a>.</p>
      <p>The code is open source under the MIT license: {ext('https://github.com/DavidOvMu23/tracksnare', 'github.com/DavidOvMu23/tracksnare')}. Licenses of the libraries used: <a href="#/licencias">Licenses</a>.</p>
    </>
  );
}

export default function Legal() {
  const lang = useLang();
  useEffect(() => {
    document.title = lang === 'es' ? 'Aviso legal y privacidad · Tracksnare' : 'Legal notice and privacy · Tracksnare';
  }, [lang]);
  return <main className="page wrap legal">{lang === 'es' ? <Es /> : <En />}</main>;
}
