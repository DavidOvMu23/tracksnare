import { useEffect, useRef, useState } from 'react';

/**
 * The 3D scenes, loaded apart so the page shows at once. Without WebGL nothing breaks:
 * the home shows its headline alone and the artist page shows the photo instead.
 */
export function WaveStage() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    let live = true;
    import('../three/wave')
      .then((m) => {
        if (live && ref.current) off = m.mountWave(ref.current);
      })
      .catch(() => ref.current?.classList.add('failed'));
    return () => {
      live = false;
      off?.();
    };
  }, []);
  return <canvas ref={ref} className="stage-canvas" aria-hidden="true" />;
}

type Orbit = { setCovers: (own: string[], other: string[]) => void; setPhoto: (u?: string) => void; dispose: () => void };

export function OrbitStage({ photo, own, covers, fallback }: { photo?: string; own: string[]; covers: string[]; fallback: React.ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [orbit, setOrbit] = useState<Orbit | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let o: Orbit | undefined;
    let live = true;
    import('../three/orbit')
      .then((m) => {
        if (!live || !ref.current) return;
        o = m.mountOrbit(ref.current);
        setOrbit(o);
      })
      .catch(() => setFailed(true));
    return () => {
      live = false;
      o?.dispose();
    };
  }, []);
  useEffect(() => orbit?.setPhoto(photo), [orbit, photo]);
  useEffect(() => orbit?.setCovers(own, covers), [orbit, own, covers]);
  if (failed) return <div className="stage-fallback">{fallback}</div>;
  return <canvas ref={ref} className="stage-canvas" aria-hidden="true" />;
}
