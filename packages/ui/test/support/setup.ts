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

afterEach(() => {
  cleanup();
  reducedMotion = false;
  prefersContrastMore = false;
});
