import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * §23.6 verification harness.
 *
 * `matchMedia` is not implemented by jsdom, but the reduced-motion contract
 * (P18.06 AC-4) and the density system both read it, so it is stubbed here with
 * a controllable value rather than in each test.
 */
let reducedMotion = false;
let prefersContrastMore = false;

export const setReducedMotion = (value: boolean) => {
  reducedMotion = value;
};
export const setPrefersContrastMore = (value: boolean) => {
  prefersContrastMore = value;
};

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches:
      (query.includes('prefers-reduced-motion') && query.includes('reduce') && reducedMotion) ||
      (query.includes('prefers-contrast') && query.includes('more') && prefersContrastMore),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

/**
 * P19.07 — jsdom implements neither `Range.getClientRects` nor
 * `Range.getBoundingClientRect`, which ProseMirror's view (the script
 * editor's engine, P19.07) calls on every selection change to keep the
 * cursor in view. Without this, any real keystroke into the editor throws.
 * Zero rects are honest here — jsdom never lays anything out.
 */
const zeroRect = (): DOMRect => ({
  top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0,
  toJSON() { return this; },
});
if (typeof Range !== 'undefined') {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList;
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = zeroRect;
  }
}
if (typeof document !== 'undefined' && !document.elementFromPoint) {
  document.elementFromPoint = () => null;
}

afterEach(() => {
  cleanup();
  reducedMotion = false;
  prefersContrastMore = false;
});
