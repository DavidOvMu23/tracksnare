/**
 * Waits that keep their pace when the tab is not in front.
 *
 * A search paces its requests with short waits (each source's queue in http.ts, the Deezer and
 * Apple Music workers in research.ts). In a hidden tab the browser slows a page's timers down: to
 * one a second at once, and after 5 minutes to one a minute (Chrome's "intensive throttling"),
 * which all but stopped a search left running in another tab. Timers in a Web Worker are not
 * slowed that way, and its messages reach the page at once: the waits are timed there.
 * Where there is no Worker (tests, old browsers), a plain setTimeout.
 */

let worker: Worker | null | undefined;
let next = 0;
const waiting = new Map<number, () => void>();

function clock(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') return worker;
  try {
    const src = 'onmessage = (e) => setTimeout(() => postMessage(e.data.id), e.data.ms);';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = (e: MessageEvent<number>) => {
      waiting.get(e.data)?.();
      waiting.delete(e.data);
    };
    // A worker that cannot start (blocked by the page's policy): plain timers from then on.
    w.onerror = () => {
      worker = null;
      for (const go of waiting.values()) go();
      waiting.clear();
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/** Resolves after `ms`, also in a background tab. */
export function sleep(ms: number): Promise<void> {
  return new Promise((go) => {
    const w = clock();
    if (!w) {
      setTimeout(go, ms);
      return;
    }
    const id = ++next;
    waiting.set(id, go);
    w.postMessage({ id, ms });
  });
}
