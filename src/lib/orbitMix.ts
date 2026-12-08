/** How many covers orbit the artist, and the share of places kept for their studio albums. */
export const ORBIT_COVERS = 96;
export const OWN_SHARE = 0.25;

/**
 * The orbit's covers in order: OWN_SHARE of the places for the artist's studio albums (they
 * repeat, far apart, when there are few), spread evenly among the rest.
 */
export function mixCovers(own: string[], other: string[], max = ORBIT_COVERS): string[] {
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
