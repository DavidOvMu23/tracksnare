/** How many covers orbit the artist, and the share of places kept for their studio albums. */
export const ORBIT_COVERS = 96;
export const OWN_SHARE = 0.25;

/**
 * The orbit's covers in order: OWN_SHARE of the places for the artist's studio albums (they
 * repeat, far apart, when there are few), spread evenly among the rest. The orbit is always full:
 * with fewer covers than places, the whole list repeats (each copy as far from the others as it
 * can be), and new covers found later take the copies' places.
 */
export function mixCovers(own: string[], other: string[], max = ORBIT_COVERS): string[] {
  // The other covers repeat to fill their share (the studio albums keep theirs).
  const ownPlaces = own.length ? Math.min(max, Math.max(own.length, Math.round(max * OWN_SHARE))) : 0;
  const out = mixOnce(own, cycle(other, max - ownPlaces), max);
  // Only studio albums, or too few of everything: the list itself repeats.
  return cycle(out, max);
}

/** `list` repeated in order up to `n` items (cut to `n` when longer). */
const cycle = (list: string[], n: number) => (list.length >= n || !list.length ? list.slice(0, Math.max(n, list.length)) : Array.from({ length: n }, (_, i) => list[i % list.length]));

function mixOnce(own: string[], other: string[], max: number): string[] {
  if (!own.length) return other.slice(0, max);
  const nOwn = Math.min(max, Math.max(own.length, Math.round(max * OWN_SHARE)));
  const nOther = Math.min(other.length, max - nOwn);
  const total = nOwn + nOther;
  const out: string[] = [];
  let o = 0;
  let r = 0;
  for (let i = 0; i < total; i++) {
    const ownTurn = o < nOwn && (Math.floor(((o + 0.5) * total) / nOwn) <= i || r >= nOther);
    out.push(ownTurn ? own[o++ % own.length] : other[r++]);
  }
  return out;
}
