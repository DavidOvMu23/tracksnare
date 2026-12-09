/** One row of the song list (cover, title, artists, role badges); tapping it opens `SongSheet`. */
import { memo } from 'react';
import { tx, useT } from '../lib/i18n';
import type { Role, Song } from '../lib/types';
import { Cover } from './Cover';
import { formatDuration } from '../lib/normalize';

export function RoleBadges({ roles, max = 3 }: { roles: Role[]; max?: number }) {
  const t = useT();
  const shown = roles.slice(0, max);
  return (
    <>
      {shown.map((r) => <span key={r} className={`badge r-${r}`}>{t.role[r]}</span>)}
      {roles.length > max && <span className="badge">+{roles.length - max}</span>}
    </>
  );
}

function SongRow({ song, n, onOpen }: { song: Song; n?: number; onOpen: (s: Song) => void }) {
  const t = useT();
  const others = [...song.mainArtists, ...song.featuredArtists];
  return (
    <button className="song" onClick={() => onOpen(song)}>
      <span className="num">{n}</span>
      <Cover song={song} play={false} />
      <div style={{ minWidth: 0 }}>
        <div className="title">
          {song.baseTitle}
          {song.version && <span className="badge version">{tx(song.version)}</span>}
        </div>
        <div className="sub">
          {others.join(', ')}
          {song.album && ` · ${song.album.title}`}
          {song.year && ` · ${song.year}`}
        </div>
      </div>
      <div className="right">
        <RoleBadges roles={song.roles} />
        <span className={`dot ${song.confidence}`} title={t.confTitle[song.confidence]} />
      </div>
      <span className="dur">{song.durationMs ? formatDuration(song.durationMs) : ''}</span>
    </button>
  );
}

export default memo(SongRow);
