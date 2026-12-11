/** A band searched as part of an artist's search, saved under the band (useResearch.ts). */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { saveBand } from '../src/lib/useResearch';
import { loadResult, saveResult } from '../src/lib/store';
import { RESULT_VERSION } from '../src/lib/version';
import type { ResearchResult, Song } from '../src/lib/types';

const song = (id: string, artist: string): Song => ({
  id, title: id, baseTitle: id, artistCredit: artist, mainArtists: [artist], featuredArtists: [], releases: [], isrcs: [], recordingIds: [id],
  credits: [{ role: 'main', label: 'Artista principal', credited: true, confidence: 'high', evidence: [{ source: 'musicbrainz', detail: 'x', scope: 'track' }] }],
  roles: ['main'], confidence: 'high', sources: ['musicbrainz'], onStreaming: true,
  flags: { live: false, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: false },
});
const search = (mbid: string, name: string, songs: Song[], bands: string[] = [], identities: ResearchResult['artist']['identities'] = []): ResearchResult => ({
  artist: { mbid, name, aliases: [], identities, links: {} }, songs, notes: [], sources: ['musicbrainz'], configured: { genius: false, discogs: false }, checked: [],
  depth: 'deep', bands, finishedAt: Date.now(), version: RESULT_VERSION,
});

const BAND = '22222222-2222-2222-2222-222222222222';
const SIDE = '55555555-5555-5555-5555-555555555555';

describe("a band's own search, saved under the band", () => {
  it('is saved as it is when the band has no search of its own with bands', async () => {
    const id = '66666666-6666-6666-6666-666666666666';
    await saveBand(id, search(id, 'Band', [song('new', 'Band')]));
    expect((await loadResult(id))?.songs.map((s) => s.id)).toEqual(['new']);
  });
  it("keeps the visitor's search of the band with its bands, with the new band part", async () => {
    await saveResult(search(SIDE, 'Side', [song('side-1', 'Side')]));
    await saveResult(search(BAND, 'Band', [song('old', 'Band'), { ...song('side-1', 'Side'), roles: ['band'] }], [SIDE], [{ id: SIDE, name: 'Side', kind: 'group', note: '' }]));
    await saveBand(BAND, search(BAND, 'Band', [song('new', 'Band')], [], [{ id: SIDE, name: 'Side', kind: 'group', note: '' }]));
    const kept = await loadResult(BAND);
    expect(kept?.bands).toEqual([SIDE]);
    expect(kept?.songs.map((s) => s.id).sort()).toEqual(['new', 'side-1']);
  });
  it('leaves it as it was when one of its bands is not saved here', async () => {
    const id = '77777777-7777-7777-7777-777777777777';
    const missing = '88888888-8888-8888-8888-888888888888';
    await saveResult(search(id, 'Band', [song('old', 'Band')], [missing]));
    await saveBand(id, search(id, 'Band', [song('new', 'Band')]));
    expect((await loadResult(id))?.songs.map((s) => s.id)).toEqual(['old']);
  });
});
