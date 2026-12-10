import * as THREE from 'three';
import { dust, startLoop } from './shared';
import { mixCovers, ORBIT_COVERS } from '../lib/orbitMix';

/**
 * Artist page: the artist's photo as a disc at the centre, and the covers of their songs
 * orbiting around it on tilted rings. New covers fly in while the search is running.
 */
const PER_RING = 24;
const MAX = ORBIT_COVERS;

export function mountOrbit(canvas: HTMLCanvasElement) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x050506, 9, 19);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.9, 9.2);
  camera.lookAt(0, 0, 0);

  const world = new THREE.Group();
  scene.add(world);
  const rings = new THREE.Group();
  rings.rotation.x = 0.5;
  rings.rotation.z = -0.1;
  world.add(rings);

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const texture = (url: string, onLoad?: () => void) => {
    const t = loader.load(url, () => {
      onLoad?.();
      if (loop.calm) render();
    });
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };

  // The photo: a disc that always faces the camera, with a thin glowing halo.
  const photoMat = new THREE.MeshBasicMaterial({ color: 0x222226, fog: false });
  const photo = new THREE.Mesh(new THREE.CircleGeometry(1.35, 96), photoMat);
  world.add(photo);
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(1.42, 1.47, 128),
    new THREE.MeshBasicMaterial({ color: 0xc8ff3d, transparent: true, opacity: 0.85, fog: false }),
  );
  world.add(halo);
  const glow = new THREE.Mesh(
    new THREE.RingGeometry(1.36, 2.4, 128),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec3 vP;
        void main(){ float r = length(vP.xy); float a = smoothstep(2.4, 1.4, r) * 0.22;
        float ang = atan(vP.y, vP.x); a *= 0.6 + 0.4 * sin(ang * 3.0 + uTime * 0.8);
        gl_FragColor = vec4(vec3(0.78, 1.0, 0.24) * a, a); }`,
    }),
  );
  world.add(glow);
  const sparks = dust(700, 3, 9, '#ffffff', 0.035);
  world.add(sparks);

  // Covers. A cover only enters the scene once its picture is ready (no empty squares): the
  // image is decoded and scaled off the main thread, and at most one picture is sent to the
  // GPU per frame, so the motion never hitches while dozens arrive. Each cover gets a fixed
  // place on the rings and never moves from it (the rings only turn slowly, all together):
  // new covers fill free places spread around the whole orbit, never next to one that looks
  // the same; the ones that drop out shrink away and free their place.
  const plane = new THREE.PlaneGeometry(0.48, 0.48);
  const bitmaps = new THREE.ImageBitmapLoader();
  bitmaps.setCrossOrigin('anonymous');
  bitmaps.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' });
  type Place = { ring: number; a: number; near: Place[]; cover?: Slot };
  type Slot = { url: string; sig: bigint; mesh: THREE.Mesh; grow: number; leaving: boolean; place: Place };
  const covers: Slot[] = [];
  const requested = new Set<string>();
  const ready: { url: string; tex: THREE.Texture; sig: bigint }[] = [];
  let order = new Map<string, number>();
  const RINGS = Math.ceil(MAX / PER_RING);
  const STEP = (Math.PI * 2) / PER_RING;
  const places: Place[] = [];
  for (let ring = 0; ring < RINGS; ring++) for (let k = 0; k < PER_RING; k++) places.push({ ring, a: k * STEP + ring * 0.4, near: [] });
  const gap = (x: number, y: number) => Math.abs(((((x - y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  for (const p of places)
    p.near = places.filter((q) => q !== p && ((q.ring === p.ring && gap(q.a, p.a) < STEP * 1.5) || (Math.abs(q.ring - p.ring) === 1 && gap(q.a, p.a) < STEP * 1.6)));
  // Order in which places fill: spread over every ring and all the way round from the start
  // (bit-reversed positions), so a half-full orbit looks evenly sparse, not lopsided.
  const rev = (i: number) => parseInt(i.toString(2).padStart(5, '0').split('').reverse().join(''), 2);
  const spread = [...Array(32).keys()].map(rev).filter((k) => k < PER_RING);
  const fillOrder: Place[] = [];
  spread.forEach((k, j) => {
    for (let r = 0; r < RINGS; r++) fillOrder.push(places[((r + j) % RINGS) * PER_RING + k]);
  });
  // Two covers look the same when their 8×8 fingerprints differ in only a few points (the same
  // art from two files: an album and its deluxe edition, or a single with the album's cover).
  const alike = (x: bigint, y: bigint) => {
    let d = x ^ y;
    let bits = 0;
    while (d && bits <= 6) {
      d &= d - 1n;
      bits++;
    }
    return bits <= 6;
  };
  // Only as many rings as the covers need (fewer covers than places left rows with one or two
  // covers): the inner ones, filled evenly. A cover goes next to its twin rather than leave a
  // hole when no other place is free.
  let active = RINGS;
  const freePlace = (sig: bigint) => {
    const free = fillOrder.filter((p) => p.ring < active && !p.cover);
    return free.find((p) => !p.near.some((q) => q.cover && alike(q.cover.sig, sig))) ?? free[0];
  };
  // 8×8 grey fingerprint of a cover: each point brighter or darker than the average.
  const fingerprint = (bmp: ImageBitmap): bigint => {
    try {
      const cv = new OffscreenCanvas(8, 8);
      const cx = cv.getContext('2d', { willReadFrequently: true })!;
      cx.drawImage(bmp, 0, 0, 8, 8);
      const px = cx.getImageData(0, 0, 8, 8).data;
      const g: number[] = [];
      for (let i = 0; i < 64; i++) g.push(px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11);
      const avg = g.reduce((x, y) => x + y, 0) / 64;
      return g.reduce((h, v, i) => (v > avg ? h | (1n << BigInt(i)) : h), 0n);
    } catch {
      return BigInt(Math.floor(Math.random() * 2 ** 50)); // unreadable: treat as unique
    }
  };
  // Aimed at a point given in world space while the rings are tilted and turned: each cover ends
  // up askew, differently around the orbit (some seen edge-on), and those edges sweep round as
  // it turns (the look of the first version). Always worked out at the same turn (POSE_TURN) with
  // the scene still, so a cover that arrives later sits in its row exactly like the first ones
  // (aimed at the current turn, each one came out askew in its own way; at turn 0 they all
  // faced the centre).
  const POSE_TURN = -1.6;
  const LEAN = (25 * Math.PI) / 180;
  const pose = (c: Slot) => {
    const { ring, a } = c.place;
    const r = 3.1 + ring * 0.6;
    const y = ring * 0.22;
    const keep = [rings.rotation.y, world.rotation.x, world.rotation.y, world.position.clone()] as const;
    rings.rotation.y = POSE_TURN;
    world.rotation.x = world.rotation.y = 0;
    world.position.set(0, 0, 0);
    world.updateWorldMatrix(true, true);
    c.mesh.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    c.mesh.lookAt(0, y, 0);
    c.mesh.rotateY(Math.PI); // the picture faces outward
    // Leaning a little (25°) instead of standing straight: at the sides of the orbit a straight
    // cover was seen edge-on, a thin sliver; leaning, more of its picture shows.
    c.mesh.rotateX(LEAN);
    [rings.rotation.y, world.rotation.x, world.rotation.y] = keep;
    world.position.copy(keep[3]);
    world.updateWorldMatrix(true, true);
  };
  const remove = (c: Slot) => {
    rings.remove(c.mesh);
    const mat = c.mesh.material as THREE.MeshBasicMaterial;
    mat.map?.dispose();
    mat.dispose();
    c.place.cover = undefined;
    covers.splice(covers.indexOf(c), 1);
    // A place is free: the waiting covers try again, first in the page's order first.
    waiting.sort((x, y) => (order.get(x.url) ?? 0) - (order.get(y.url) ?? 0));
    ready.unshift(...waiting.splice(0));
    if (loop.calm) for (let n = ready.length; n > 0; n--) {
      const r = ready.shift()!;
      addCover(r.url, r.tex, r.sig);
    }
  };
  // Covers ready but with no place yet (the orbit is full while others shrink away, or the only
  // free places are next to their twin): they wait and go in as soon as a place frees up.
  const waiting: { url: string; tex: THREE.Texture; sig: bigint }[] = [];
  const addCover = (url: string, tex: THREE.Texture, sig: bigint) => {
    if (!order.has(url)) return tex.dispose();
    const place = freePlace(sig);
    if (!place) return void waiting.push({ url, tex, sig });
    loop.renderer.initTexture(tex); // upload now, not in the middle of a draw
    const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const c: Slot = { url, sig, mesh, grow: loop.calm ? 1 : 0, leaving: false, place };
    place.cover = c;
    covers.push(c);
    mesh.scale.setScalar(loop.calm ? 1 : 0.001);
    rings.add(mesh);
    pose(c);
  };
  // Covers that failed to load are skipped and the next ones take their place, so the orbit
  // stays full.
  const failed = new Set<string>();
  let lastOwn: string[] = [];
  let lastOther: string[] = [];
  const setCovers = (own: string[], other: string[]) => {
    lastOwn = own;
    lastOther = other;
    apply();
  };
  const apply = () => {
    const urls = mixCovers(lastOwn.filter((u) => !failed.has(u)), lastOther.filter((u) => !failed.has(u)), MAX);
    // The same cover may come more than once (an artist's few studio albums repeat): each copy
    // is its own entry, "url#n".
    const count = new Map<string, number>();
    const wanted = urls.slice(0, MAX).map((u) => {
      const n = count.get(u) ?? 0;
      count.set(u, n + 1);
      return `${u}#${n}`;
    });
    order = new Map(wanted.map((u, i) => [u, i]));
    const need = Math.min(RINGS, Math.max(1, Math.ceil(wanted.length / PER_RING)));
    if (need > active || covers.every((c) => c.place.ring < need)) active = need;
    // More rings open (more covers found): the waiting covers go in now.
    if (waiting.length) ready.unshift(...waiting.splice(0));
    if (loop.calm) for (let n = ready.length; n > 0; n--) {
      const r = ready.shift()!;
      addCover(r.url, r.tex, r.sig);
    }
    for (const c of [...covers]) {
      if (order.has(c.url)) {
        c.leaving = false; // back in the list while shrinking away: grows back
        continue;
      }
      if (c.leaving) continue;
      if (loop.calm) remove(c);
      else c.leaving = true;
    }
    for (const q of [ready, waiting]) for (let i = q.length - 1; i >= 0; i--) if (!order.has(q[i].url)) q.splice(i, 1)[0].tex.dispose();
    for (const url of requested) if (!order.has(url) && !covers.some((c) => c.url === url)) requested.delete(url);
    for (const url of wanted) {
      if (requested.has(url)) continue;
      requested.add(url);
      bitmaps.load(
        url.slice(0, url.lastIndexOf('#')),
        (bmp) => {
          const tex = new THREE.Texture(bmp as ImageBitmap);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.flipY = false; // already flipped while decoding
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          if (disposed || !order.has(url)) return tex.dispose();
          const sig = fingerprint(bmp as ImageBitmap);
          if (loop.calm) {
            addCover(url, tex, sig);
            render();
          } else ready.push({ url, tex, sig });
        },
        undefined,
        () => {
          // Missing cover: never shown; the next one takes its place.
          requested.delete(url);
          failed.add(url.slice(0, url.lastIndexOf('#')));
          if (!disposed) apply();
        },
      );
    }
    if (loop.calm) render();
  };
  let photoUrl: string | undefined;
  const setPhoto = (url?: string) => {
    if (!url || url === photoUrl) return;
    photoUrl = url;
    photoMat.map?.dispose();
    const tex = texture(url, () => {
      // Like CSS object-fit: cover on the round disc: a centred square, never stretched. On a
      // portrait photo the square sits near the top, where the face usually is.
      const img = tex.image as { width: number; height: number } | undefined;
      if (img?.width && img.height) {
        const r = img.width / img.height;
        tex.repeat.set(r > 1 ? 1 / r : 1, r < 1 ? r : 1);
        tex.offset.set(r > 1 ? (1 - 1 / r) / 2 : 0, r < 1 ? (1 - r) * 0.82 : 0);
      }
      photoMat.color.set(0xffffff);
      photoMat.needsUpdate = true;
    });
    photoMat.map = tex;
  };

  let disposed = false;
  let offsetX = 0;
  let scrollK = 0;
  const onScroll = () => (scrollK = Math.min(1, scrollY / innerHeight));
  addEventListener('scroll', onScroll, { passive: true });
  const render = () => loop.renderer.render(scene, camera);

  const loop = startLoop(
    canvas,
    (dt, t) => {
      const p = loop.pointer;
      rings.rotation.y += dt * 0.09;
      world.rotation.y += (p.x * 0.18 - world.rotation.y) * 0.05;
      world.rotation.x += (-p.y * 0.08 - world.rotation.x) * 0.05;
      world.position.x += (offsetX - world.position.x) * (loop.calm ? 1 : 0.08);
      // Scrolling down pulls the orbit back and up.
      world.position.y += (scrollK * 1.6 - world.position.y) * 0.1;
      world.position.z += (-scrollK * 3 - world.position.z) * 0.1;
      (glow.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      sparks.rotation.y -= dt * 0.015;
      const next = ready.shift();
      if (next) addCover(next.url, next.tex, next.sig);
      for (const c of [...covers]) {
        if (c.leaving) {
          c.grow = Math.max(0, c.grow - dt * 2);
          c.mesh.scale.setScalar(Math.max(0.001, 1 - Math.pow(1 - c.grow, 3)));
          if (c.grow === 0) remove(c);
        } else if (c.grow < 1) {
          c.grow = Math.min(1, c.grow + dt * 1.6);
          c.mesh.scale.setScalar(Math.max(0.001, 1 - Math.pow(1 - c.grow, 3)));
        }
      }
      // The photo and its halo keep facing the camera.
      [photo, halo, glow].forEach((m) => m.quaternion.copy(world.quaternion).invert());
      render();
    },
    (w, h) => {
      camera.aspect = w / h;
      const wide = w / h > 1.15;
      offsetX = wide ? 2.9 : 0;
      camera.position.z = wide ? 10.5 : 14;
      camera.updateProjectionMatrix();
      if (loop.calm) {
        world.position.x = offsetX;
        render();
      }
    },
  );

  return {
    setCovers,
    setPhoto,
    dispose: () => {
      disposed = true;
      removeEventListener('scroll', onScroll);
      [...ready, ...waiting].forEach((r) => r.tex.dispose());
      loop.dispose();
      [...covers].forEach(remove);
      plane.dispose();
      photoMat.map?.dispose();
    },
  };
}
