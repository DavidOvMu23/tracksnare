/**
 * GSAP motion helpers for the UI: headlines revealed letter by letter, sections fading in on
 * scroll, counters that count up, and a subtle 3D tilt on hover. All of them respect
 * `prefers-reduced-motion`.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';
import { useRef, type RefObject } from 'react';

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Big headings arrive letter by letter, as if lifted from below. */
export function useSplitReveal(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  useGSAP(
    () => {
      if (!ref.current || calm()) return;
      const split = SplitText.create(ref.current, { type: 'chars,words', mask: 'words', aria: 'auto' });
      // The word masks clip tight type (overhangs, descenders): give them room while it plays,
      // and remove the split entirely once it has finished.
      split.masks.forEach((m) => gsap.set(m, { padding: '0.12em 0.08em', margin: '-0.12em -0.08em' }));
      gsap.from(split.chars, {
        yPercent: 110, rotate: 6, duration: 1.1, ease: 'expo.out', stagger: 0.025, delay: 0.1,
        onComplete: () => split.revert(),
      });
    },
    { dependencies: deps, scope: ref, revertOnUpdate: true },
  );
}

/** Anything with .reveal inside the scope rises in when scrolled into view. */
export function useScrollReveal(scope: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useGSAP(
    () => {
      if (calm() || !scope.current) return;
      // Each element gets one trigger, once: when the page adds elements (the recent artists
      // load), only the new ones are set up, and nothing already moving is stopped or replayed.
      const fresh = [...scope.current.querySelectorAll<HTMLElement>('.reveal:not([data-reveal])')];
      if (!fresh.length) return;
      fresh.forEach((el) => (el.dataset.reveal = ''));
      gsap.set(fresh, { opacity: 0 });
      ScrollTrigger.batch(fresh, {
        start: 'top 88%',
        once: true,
        onEnter: (els) => {
          // A CSS transition on transform (the cards' tilt) would chase every frame and make the
          // rise look doubled: off while rising, back afterwards.
          gsap.set(els, { transition: 'none' });
          gsap.fromTo(els, { y: 48, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: 'expo.out', stagger: 0.08, clearProps: 'transform,opacity,transition' });
        },
      });
      // New elements move the ones below them: measure the start points again.
      ScrollTrigger.refresh();
      // When the page goes away (or React mounts it twice in development), start over.
      return () => fresh.forEach((el) => delete el.dataset.reveal);
    },
    { dependencies: deps, scope },
  );
}

/** A number that counts up to its value. */
export function useCountUp(value: number) {
  const ref = useRef<HTMLElement>(null);
  const from = useRef(0);
  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      if (calm()) return void (el.textContent = String(value));
      const o = { v: from.current };
      gsap.to(o, {
        v: value,
        duration: 1.4,
        ease: 'expo.out',
        onUpdate: () => (el.textContent = String(Math.round(o.v))),
        onComplete: () => void (from.current = value),
      });
    },
    { dependencies: [value] },
  );
  return ref;
}

/** Cards lean toward the pointer in 3D. */
export function tilt(e: React.PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - 0.5;
  const y = (e.clientY - r.top) / r.height - 0.5;
  el.style.setProperty('--rx', `${(-y * 14).toFixed(2)}deg`);
  el.style.setProperty('--ry', `${(x * 16).toFixed(2)}deg`);
  el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
  el.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
}
export function untilt(e: React.PointerEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--rx', '0deg');
  e.currentTarget.style.setProperty('--ry', '0deg');
}
