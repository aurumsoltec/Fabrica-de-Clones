import type { Config } from 'tailwindcss';
import { vyraTailwindPreset } from '@vyra/ui';

/**
 * Tailwind configuration (P15.01, ADR-0003).
 *
 * `packages/ui` components render fixed `vyra-*` classes resolved by
 * `packages/ui/styles/components.css` — they do not use Tailwind utility
 * classes. Tailwind here is for `apps/web`'s own screen-composition layer
 * (P15's route/layout/data-binding code): grids, flex layouts and the rare
 * token-backed utility, all constrained to VYRA's scale by
 * `vyraTailwindPreset` (P18.04/AC-3 — the preset removes Tailwind's default
 * spacing/color/shadow scales, so an arbitrary un-tokenised value cannot be
 * reached through a utility class either).
 */
const config: Config = {
  presets: [vyraTailwindPreset as Config],
  content: ['./src/**/*.{ts,tsx}'],
};

export default config;
