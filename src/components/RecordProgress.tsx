import { useEffect, useRef, useState } from 'react';

/**
 * Search progress as a record playing: the disc spins with the artist's photo as its label,
 * the tonearm moves from the rim toward the label as the search advances, and the grooves it
 * has already played glow lime, so the record fills up.
 *
 * The search runs on the main thread and can keep it busy for moments, so nothing here
 * animates per frame in JavaScript: the disc is drawn only when the progress changes and spins
 * by a CSS animation, and the arm moves by a CSS transition (both run on the compositor and
 * keep going while the page is busy). Under reduced motion the disc stands still.
 */

// Layout inside the square box, as fractions of its side.
const R = 0.38; // disc radius
const CX = 0.41; // disc centre
const CY = 0.55;
const PIVOT = { x: CX + R * 1.1, y: CY - R * 0.78 };
const OUTER = R * 0.95; // first groove
const LABEL = R * 0.3; // label radius
const LAST = LABEL * 1.12; // last groove
const ARM = Math.hypot(PIVOT.x - CX, PIVOT.y - CY) * 1.02;

/** Radius of the groove playing at this progress. */
const playAt = (ratio: number) => OUTER - (OUTER - LAST) * Math.min(1, Math.max(0.02, ratio));

/** Angle of the arm (degrees, from the pivot) that puts the stylus on the groove of radius `play`. */
function armAngle(play: number) {
  const dx = PIVOT.x - CX;
  const dy = PIVOT.y - CY;
  const d = Math.hypot(dx, dy);
  const along = (d * d + play * play - ARM * ARM) / (2 * d);
  const h = Math.sqrt(Math.max(0, play * play - along * along));
  const ux = dx / d;
  const uy = dy / d;
  const tip = { x: CX + ux * along + uy * h, y: CY + uy * along - ux * h };
  return (Math.atan2(tip.y - PIVOT.y, tip.x - PIVOT.x) * 180) / Math.PI;
}

export default function RecordProgress({ ratio, photo }: { ratio: number; found?: number; confirmed?: number; photo?: string }) {
  const disc = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [box, setBox] = useState(0);

  useEffect(() => {
    setImg(null);
    if (!photo) return;
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => setImg(i);
    i.src = photo;
  }, [photo]);

  useEffect(() => {
    const el = disc.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Redraw the disc when the progress, the photo or the size changes (never per frame).
  useEffect(() => {
    const cv = disc.current;
    const cx = cv?.getContext('2d');
    if (!cv || !cx || !box) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const S = box;
    const r = R * S;
    cv.width = cv.height = Math.round(r * 2 * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.translate(r, r);
    const outer = OUTER * S;
    const label = LABEL * S;
    const last = LAST * S;
    const play = playAt(ratio) * S;

    const base = cx.createRadialGradient(0, 0, label, 0, 0, r);
    base.addColorStop(0, '#141417');
    base.addColorStop(0.6, '#0b0b0d');
    base.addColorStop(1, '#050506');
    cx.fillStyle = base;
    cx.beginPath();
    cx.arc(0, 0, r, 0, Math.PI * 2);
    cx.fill();

    // Grooves: lime where the stylus has already played.
    cx.lineWidth = 0.7;
    let g = 0;
    for (let rr = outer; rr > last; rr -= 1.6, g++) {
      const played = rr >= play;
      const a = (played ? 0.3 : 0.05) + (g % 4 === 0 ? 0.06 : 0);
      cx.strokeStyle = played ? `rgba(200,255,61,${a})` : `rgba(255,255,255,${a})`;
      cx.beginPath();
      cx.arc(0, 0, rr, 0, Math.PI * 2);
      cx.stroke();
    }
    // Gaps between tracks.
    cx.lineWidth = 1.4;
    cx.strokeStyle = 'rgba(0,0,0,.7)';
    for (const f of [0.8, 0.62, 0.47]) {
      cx.beginPath();
      cx.arc(0, 0, label + (outer - label) * f, 0, Math.PI * 2);
      cx.stroke();
    }
    // The groove playing now.
    cx.lineWidth = 1.2;
    cx.strokeStyle = 'rgba(200,255,61,.75)';
    cx.beginPath();
    cx.arc(0, 0, play, 0, Math.PI * 2);
    cx.stroke();

    // Light on vinyl: two soft wedges, drawn on the disc so they turn with it.
    if ('createConicGradient' in cx) {
      const sheen = cx.createConicGradient(-0.7, 0, 0);
      for (const [at, al] of [[0, 0], [0.06, 0.13], [0.12, 0], [0.5, 0], [0.56, 0.09], [0.62, 0], [1, 0]] as const)
        sheen.addColorStop(at, `rgba(255,255,255,${al})`);
      cx.fillStyle = sheen;
      cx.beginPath();
      cx.arc(0, 0, outer, 0, Math.PI * 2);
      cx.arc(0, 0, label, 0, Math.PI * 2, true);
      cx.fill();
    }
    cx.strokeStyle = 'rgba(255,255,255,.16)';
    cx.lineWidth = 1;
    cx.beginPath();
    cx.arc(0, 0, r - 0.5, 0, Math.PI * 2);
    cx.stroke();

    // Label: the artist's photo, with a lime rim and the spindle.
    cx.save();
    cx.beginPath();
    cx.arc(0, 0, label, 0, Math.PI * 2);
    cx.clip();
    if (img) {
      // A square from the photo (not the whole photo squeezed into the label): centred across,
      // the upper part kept on tall photos (faces), as the photos elsewhere are cropped.
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const side = Math.min(w, h);
      const sx = (w - side) / 2;
      const sy = h > w ? (h - side) * 0.22 : 0;
      cx.drawImage(img, sx, sy, side, side, -label, -label, label * 2, label * 2);
    }
    else {
      cx.fillStyle = '#c8ff3d';
      cx.fill();
    }
    cx.restore();
    cx.strokeStyle = '#c8ff3d';
    cx.lineWidth = 1.5;
    cx.beginPath();
    cx.arc(0, 0, label, 0, Math.PI * 2);
    cx.stroke();
    cx.fillStyle = '#d9d9d4';
    cx.beginPath();
    cx.arc(0, 0, Math.max(2, r * 0.03), 0, Math.PI * 2);
    cx.fill();
  }, [ratio, img, box]);

  // The arm, in a 100-unit box: drawn along +x from the pivot, then turned to its angle.
  const u = 100;
  const L = ARM * u;
  const rr = R * u;
  const px = PIVOT.x * u;
  const py = PIVOT.y * u;
  return (
    <div className="record">
      <canvas
        ref={disc}
        className="record-disc"
        style={{ left: `${(CX - R) * 100}%`, top: `${(CY - R) * 100}%`, width: `${R * 200}%`, height: `${R * 200}%` }}
      />
      <svg className="record-arm" viewBox={`0 0 ${u} ${u}`} aria-hidden="true">
        <defs>
          <radialGradient id="stylus-glow">
            <stop offset="0" stopColor="#c8ff3d" stopOpacity=".5" />
            <stop offset="1" stopColor="#c8ff3d" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g className="arm" style={{ transform: `rotate(${armAngle(playAt(ratio))}deg)`, transformOrigin: `${px}px ${py}px` }}>
          <g transform={`translate(${px} ${py})`}>
            <rect x={-rr * 0.34} y={-rr * 0.075} width={rr * 0.2} height={rr * 0.15} rx="0.8" fill="#2a2a30" stroke="rgba(255,255,255,.25)" strokeWidth="0.4" />
            <polyline points={`0,0 ${L * 0.78},${rr * 0.06} ${L},0`} fill="none" stroke="#cfcfca" strokeWidth={Math.max(0.9, rr * 0.035)} strokeLinecap="round" strokeLinejoin="round" />
            <g transform={`translate(${L} 0) rotate(${(-Math.atan2(rr * 0.06, L * 0.22) * 180) / Math.PI})`}>
              <circle r={rr * 0.14} fill="url(#stylus-glow)" />
              <rect x={-rr * 0.13} y={-rr * 0.06} width={rr * 0.17} height={rr * 0.12} rx="0.8" fill="#e8e8e3" />
              <rect x={-rr * 0.02} y={-rr * 0.035} width={rr * 0.05} height={rr * 0.07} fill="#c8ff3d" />
            </g>
          </g>
        </g>
        <circle cx={px} cy={py} r={rr * 0.13} fill="#1d1d22" stroke="rgba(255,255,255,.22)" strokeWidth="0.4" />
        <circle cx={px} cy={py} r={rr * 0.055} fill="#cfcfca" />
      </svg>
    </div>
  );
}
