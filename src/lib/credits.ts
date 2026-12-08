import type { Role } from './types';

/** MusicBrainz artist-credit entry. */
export interface MBCredit {
  name: string;
  joinphrase?: string;
  artist: { id: string; name: string };
}

const FEAT_JOIN = /\b(feat\.?|ft\.?|featuring|with|con)\b/i;

/**
 * Role of the researched artist in a recording's artist credit:
 * "A feat. B" → A main, B featured; "A & B" / "A x B" → both main.
 * Returns undefined if none of the identities appears.
 */
export function roleInArtistCredit(ac: MBCredit[] | undefined, identityIds: Set<string>): { role: 'main' | 'featured'; creditedAs: string; artistId: string } | undefined {
  if (!ac?.length) return undefined;
  const i = ac.findIndex((c) => identityIds.has(c.artist.id));
  if (i < 0) return undefined;
  const featured = ac.slice(0, i).some((c) => FEAT_JOIN.test(c.joinphrase ?? ''));
  return { role: featured ? 'featured' : 'main', creditedAs: ac[i].name, artistId: ac[i].artist.id };
}

/** "A feat. B & C" → { main: [A], featured: [B, C] }. */
export function splitArtistCredit(ac: MBCredit[] | undefined): { main: string[]; featured: string[]; text: string } {
  const main: string[] = [];
  const featured: string[] = [];
  let inFeat = false;
  let text = '';
  for (const c of ac ?? []) {
    (inFeat ? featured : main).push(c.name);
    text += c.name + (c.joinphrase ?? '');
    if (FEAT_JOIN.test(c.joinphrase ?? '')) inFeat = true;
  }
  return { main, featured, text: text.trim() };
}

export const ATTR_ES: Record<string, string> = {
  'background vocals': 'Coros',
  'lead vocals': 'Voz principal',
  'additional': 'adicional',
  'guest': 'invitado',
  'co': 'co',
  'executive': 'ejecutiva',
  'assistant': 'asistente',
  'keyboard': 'teclados',
  'guitar': 'guitarra',
  'bass guitar': 'bajo',
  'drums (drum set)': 'batería',
  'drums': 'batería',
  'piano': 'piano',
  'synthesizer': 'sintetizador',
  'drum machine': 'caja de ritmos',
  'percussion': 'percusión',
  'trumpet': 'trompeta',
  'saxophone': 'saxofón',
};

const tr = (a: string) => ATTR_ES[a] ?? a;

/** Maps a MusicBrainz relationship (artist → recording/release/work) to our role and a Spanish label. */
export function mapRelationship(type: string, attributes: string[] = []): { role: Role; label: string } | undefined {
  const attrs = attributes.map((a) => a.toLowerCase());
  switch (type) {
    case 'vocal': {
      if (attrs.includes('background vocals')) return { role: 'vocals', label: 'Coros' };
      if (attrs.includes('lead vocals')) return { role: 'vocals', label: 'Voz principal' };
      const v = attrs.filter((a) => a !== 'additional' && a !== 'guest' && a !== 'solo');
      return { role: 'vocals', label: v.length ? `Voces (${v.map(tr).join(', ')})` : attrs.includes('additional') ? 'Voces adicionales' : 'Voces' };
    }
    case 'performer':
    case 'performing orchestra':
      return { role: 'vocals', label: attrs.includes('guest') ? 'Intérprete invitado' : 'Intérprete' };
    case 'instrument':
      return { role: 'instrument', label: attrs.length ? attrs.filter((a) => a !== 'additional' && a !== 'guest').map(tr).join(', ').replace(/^./, (c) => c.toUpperCase()) || 'Instrumentos' : 'Instrumentos' };
    case 'producer':
      return {
        role: 'production',
        label: attrs.includes('executive') ? 'Producción ejecutiva' : attrs.includes('co') ? 'Coproducción' : attrs.includes('additional') ? 'Producción adicional' : 'Producción',
      };
    case 'mix':
    case 'mix-DJ':
      return { role: 'engineering', label: 'Mezcla' };
    case 'mastering':
      return { role: 'engineering', label: 'Masterización' };
    case 'recording':
      return { role: 'engineering', label: 'Grabación' };
    case 'engineer':
    case 'audio':
    case 'sound':
      return { role: 'engineering', label: 'Ingeniería' };
    case 'programming':
      return { role: 'instrument', label: 'Programación' };
    case 'arranger':
    case 'instrument arranger':
    case 'vocal arranger':
    case 'orchestrator':
      return { role: 'instrument', label: 'Arreglos' };
    case 'remixer':
      return { role: 'remix', label: 'Remix' };
    case 'writer':
      return { role: 'writing', label: 'Autoría' };
    case 'composer':
      return { role: 'writing', label: 'Música' };
    case 'lyricist':
      return { role: 'writing', label: 'Letra' };
    case 'librettist':
      return { role: 'writing', label: 'Libreto' };
    default:
      return undefined;
  }
}
