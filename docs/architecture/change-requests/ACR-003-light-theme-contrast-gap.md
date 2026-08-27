# ARCHITECTURE CHANGE REQUEST 003 — the light theme cannot satisfy the §5.5 contrast contract

- **Raised by**: Wave 2 execution, story `P18.02`
- **Status**: `OPEN — blocking`
- **Raised on**: 2026-08-27
- **Blocks**: `P18.02` only
- **Does not block**: every other `P18` story — none depends on `P18.02`

---

## The conflict

`P18.02` **AC-4** requires a contrast conformance test that computes every
semantic foreground/background pair **in both themes** and asserts the §5.5
minimums. Running that computation over the canonical token values gives:

| Theme | §5.5 failures |
|---|---|
| **carbon / dark** (canonical) | **0** |
| **light** | **16** |

The dark theme — the one §4.2 calls canonical — is fully conformant. The light
theme is not, and it cannot be made conformant without inventing colour values
that the Product Experience does not define.

### Cause 1 — §4.6 remaps only the foundation

§4.6 tabulates exactly these semantic roles for light: `bg-base`, `surface-1..4`,
`border-subtle`, `border-default`, `text-primary`, `text-secondary`,
`text-tertiary`, `accent-solid`, `text-on-accent`.

It does **not** remap the §5.1 status palette or `accent-text`. But §5.1's own
column header reads *"Text/icon **on dark**"* — those seven values are specified
for dark surfaces only. Used unchanged on light surfaces they measure:

| Pair (light) | Measured | §5.5 minimum |
|---|---|---|
| `status-active-text` on `surface-1` | 1.27:1 | 3:1 |
| `status-success-text` on `surface-1` | 1.74:1 | 3:1 |
| `status-identity-text` on `surface-1` | 1.80:1 | 3:1 |
| `status-info-text` on `surface-1` | 1.93:1 | 3:1 |
| `status-neutral-text` on `surface-1` | 2.15:1 | 3:1 |
| `status-danger-text` on `surface-1` | 2.53:1 | 3:1 |
| `status-warning-text` on `surface-1` | 1.61:1 | 3:1 |
| `accent-text` on `surface-1` | 1.27:1 | 3:1 |

(and the same eight again on `surface-2`, which is darker still in light mode.)

### Cause 2 — white on `lime-700` is 4.43:1

§4.6 sets light `accent-solid` = `lime-700` (`#5F830F`) and light
`text-on-accent` = `#FFFFFF`. That pair measures **4.43:1**.

§5.5 requires **4.5:1** for body text. Button and control labels use `label-md`
(13px), so the body-text line applies, not the ≥24px display line. It misses by
0.07 — small, but §5.5 is a stated minimum and `P18.02` AC-4 asserts it.

## Why this was not decided inside the story

Both causes require **new colour values**, and `VYRA_PRODUCT_EXPERIENCE.md` §0.1
makes this document the authority on the visual system. Choosing a light-theme
`status-success-text`, or darkening light `accent-solid`, is a visual-identity
decision, not an implementation detail — and the wave instruction is explicit
that the Product Experience is frozen and must not be reinterpreted.

| Option | Why it is not a story-level decision |
|---|---|
| Derive light status colours by darkening the dark ones | Invents eight brand colours. §5.3 ties colour to domain semantics, so the choice is meaningful, not mechanical. |
| Darken light `accent-solid` past `lime-700` | Changes the accent ramp §4.5 fixes, and `lime-700` is named there as "Accent on light theme fills". |
| Use `text-primary` instead of white on light accent | Contradicts §4.6, which sets light `text-on-accent` to `#FFFFFF` explicitly. |
| Lower the §5.5 minimum for light | Weakens an accessibility contract to make an implementation pass — the opposite of what AC-4 exists to do. |
| Ship light non-conformant | Contradicts AC-4, and §23 treats accessibility as an architectural requirement rather than later polish. |

## Recommendation (minimal)

Extend §4.6's remap table with the roles it currently omits, and adjust the one
marginal pair:

1. Add light-theme values for the seven `status-*-text` roles and for
   `accent-text`, each meeting 3:1 on `surface-1` **and** `surface-2`. In
   practice this means the `-700`/`-800` end of each status ramp rather than the
   `-300`/`-400` end used on dark.
2. Either set light `text-on-accent` to a dark ink (which reaches ~9:1 on
   `lime-700`) **or** define a light `accent-solid` one step darker. The first
   is smaller and keeps §4.5's ramp untouched.

Both are additive to §4.6 and change nothing about the canonical dark theme.

## Required to unblock

1. The light-theme values recorded in `VYRA_PRODUCT_EXPERIENCE.md` §4.6.
2. `LIGHT_THEME_OVERRIDES` in `packages/ui/src/tokens/semantics.ts` widened to
   match — it is already structured to take them, so this is a data change.
3. `P18.02` AC-4 then passes for both themes with no test change: the contrast
   engine already enumerates and checks both.

## Execution state at the time of raising

The contrast engine, the §5.5 pair enumeration and the dark-theme conformance
are implemented and green (0 failures on carbon). Only the light-theme half is
stopped. No other `P18` story depends on `P18.02`, so `P18.03`–`P18.16`
proceed.
