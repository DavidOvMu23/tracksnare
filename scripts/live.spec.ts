// Manual live run of the research engine in Node (real MusicBrainz, Deezer stubbed).
// Run: npx vitest run scripts/live.spec.ts --testTimeout=900000
import 'fake-indexeddb/auto';
import { it } from 'vitest';

it('live research', async () => {
  (globalThis as any).document = { head: { appendChild: (s: any) => setTimeout(() => (globalThis as any)[s.src.match(/callback=(\w+)/)[1]]?.(null)) }, createElement: () => ({ remove() {} }) };
  (globalThis as any).window = globalThis;
  // Node has no browser User-Agent; MusicBrainz rejects anonymous clients.
  const f = globalThis.fetch;
  globalThis.fetch = (u: any, init: any = {}) => f(u, { ...init, headers: { ...(init.headers ?? {}), 'User-Agent': 'Tracksnare/1.0 ( dev check )' } });
  const { research } = await import('../src/lib/research');
  const { buildSongs } = await import('../src/lib/merge');
  const mbid = process.env.MBID ?? 'a0e8a1b1-5f8f-475a-a253-17415c17d0ff';
  const t0 = Date.now();
  let partials = 0;
  let maxBuild = 0;
  const r = await research(mbid, {
    onProgress: (p) => process.stdout.write(`\r${((Date.now() - t0) / 1000).toFixed(0)}s ${p.phase} ${p.message.slice(0, 60).padEnd(60)} songs=${p.songs}   `),
    onPartial: (res) => {
      partials++;
      const t = performance.now();
      buildSongs({ observations: [], artistNameKeys: new Set() });
      maxBuild = Math.max(maxBuild, performance.now() - t);
      void res;
    },
  });
  process.stdout.write("\n" + `\nDONE in ${((Date.now() - t0) / 1000).toFixed(0)}s, songs=${r.songs.length}, partials=${partials}`);
  const byRole: Record<string, number> = {};
  for (const s of r.songs) for (const ro of s.roles) byRole[ro] = (byRole[ro] ?? 0) + 1;
  process.stdout.write("\n" + JSON.stringify({ byRole, streaming: r.songs.filter((s) => s.onStreaming).length, notes: r.notes, ms: Date.now() - t0 }) + "\n");
  const st = r.songs.filter((s) => s.onStreaming);
  const plat: Record<string, number> = {};
  for (const s of st) {
    const ps = new Set<string>(s.deezer ? ['deezer'] : []);
    for (const rel of s.releases) for (const k of Object.keys(rel.links ?? {})) ps.add(k);
    for (const k of ps) plat[k] = (plat[k] ?? 0) + 1;
  }
  process.stdout.write("\nLINKS among " + st.length + " streaming songs: " + JSON.stringify(plat) + "\n");
  process.stdout.write("\n" + r.songs.slice(0, 8).map((s) => `${s.date} ${s.title} — ${s.artistCredit} [${s.roles}] ${s.album?.title}`).join('\n') + '\n');
});
