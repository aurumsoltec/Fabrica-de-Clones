# ARCHITECTURE CHANGE REQUEST 003 — the light theme cannot satisfy the §5.5 contrast contract

- **Raised by**: Wave 2 execution, story `P18.02`
- **Status**: `ACCEPTED — applied 2026-08-27`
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

## Recommendation (minimal) — APPROVED, Tier B applied

### Correction to the original recommendation

The first draft of this ACR suggested swapping light `text-on-accent` to a dark
ink, claiming it would reach ~9:1. **That is wrong.** Measured against
`lime-700` (`#5F830F`):

| Ink on light `accent-solid` `#5F830F` | Ratio |
|---|---|
| `#FFFFFF` (current, §4.6) | 4.43:1 |
| `ink-900` `#0A0D04` | 4.42:1 |
| `ink-950` `#0E1012` | 4.30:1 |
| `lime-100` `#EAFCC4` | 4.05:1 |

`lime-700` sits almost exactly at the worst point of the curve: **no ink
reaches 4.5:1**, because darkening the text improves nothing that lightening
does not undo. The fill itself has to move.

### Principle applied

Hue and saturation are held **fixed**; only lightness moves, and only as far as
the gate requires. Where the palette already defines a light-theme step
(§4.5 names `lime-700` "Accent on light theme fills" and `violet-700` "Violet on
light theme"), that existing step is reused rather than a new colour invented.
No new token roles are introduced — every value below fills a role that already
exists in `semantics.ts`.

### Which minimum applies

§5.5 sets 4.5:1 for body text and 3:1 for icons and control boundaries. A status
chip is not an icon: §5.2 requires that "the label always accompanies it", so
the chip renders **text**. Both tiers are therefore given below, and **Tier B
(4.5:1) is the recommended one** because it is valid whether the token is used
as a label or as an icon.

---

### Tier B — recommended (4.5:1, valid as text)

| Semantic role | Dark (unchanged) | Proposed light | vs `surface-1` `#FFFFFF` | vs `surface-2` `#F1F3F3` |
|---|---|---|---|---|
| `status-success-text` | `#4FDCA0` | **`#197E53`** | 5.06:1 | 4.54:1 |
| `status-warning-text` | `#F7C465` | **`#976508`** | 5.02:1 | 4.51:1 |
| `status-danger-text` | `#FF7A78` | **`#E00300`** | 5.02:1 | 4.51:1 |
| `status-info-text` | `#7FC0FF` | **`#006DD7`** | 5.04:1 | 4.52:1 |
| `status-neutral-text` | `#A9B2B8` | **`#647179`** | 5.02:1 | 4.51:1 |
| `status-active-text` | `#C4F55B` | **`#557510`** | 5.33:1 | 4.79:1 |
| `status-identity-text` | `#C6B8FD` | **`#6D28D9`** *(violet-700, existing)* | 7.10:1 | 6.38:1 |
| `accent-text` | `#C4F55B` | **`#557510`** | 5.33:1 | 4.79:1 |

### The accent fill pair

| Token | Current light | Proposed light | Result |
|---|---|---|---|
| `accent-solid` | `lime-700` `#5F830F` | **`#557510`** | — |
| `text-on-accent` | `#FFFFFF` | **`#FFFFFF`** (unchanged) | **5.33:1** ✅ |

`#557510` is `lime-700` darkened by roughly 7% lightness at the same hue (79°)
and the same saturation. It sits between `lime-700` (`#5F830F`) and `lime-900`
(`#2E400B`) on the existing ramp, and **one value serves three roles** —
`accent-solid`, `accent-text` and `status-active-text` — so the light theme
gains exactly one new lime step rather than three.

§4.6's `text-on-accent: #FFFFFF` is kept exactly as written.

---

### Tier A — alternative (3:1, icon/large-text only)

Preserves the palette more closely, but is only defensible if a status token is
never used as a text label — which §5.2 makes unlikely.

| Role | Proposed light | vs `surface-1` | vs `surface-2` |
|---|---|---|---|
| `status-success-text` | `#209F69` | 3.37:1 | 3.03:1 |
| `status-warning-text` | `#BE7F0A` | 3.37:1 | 3.03:1 |
| `status-danger-text` | `#FF4845` | 3.35:1 | 3.01:1 |
| `status-info-text` | `#168CFF` | 3.37:1 | 3.03:1 |
| `status-neutral-text` | `#818E97` | 3.36:1 | 3.02:1 |
| `status-active-text` | `#5F830F` *(lime-700, existing)* | 4.43:1 | 3.98:1 |
| `status-identity-text` | `#6D28D9` *(violet-700, existing)* | 7.10:1 | 6.38:1 |
| `accent-text` | `#5F830F` *(lime-700, existing)* | 4.43:1 | 3.98:1 |

Tier A still does **not** fix the `accent-solid` / `text-on-accent` pair; that
change is required under either tier.

### Identity impact

- **lime remains the primary accent** — one darker step is added for light only;
  the dark theme, which §4.2 makes canonical, is untouched.
- **violet keeps its four sanctioned families** and reuses the `violet-700` step
  the document already defines for light.
- Every status hue is preserved to the degree: 154° success, 39° warning, 1°
  danger, 210° info, 204° neutral, 79° active, 252° identity.
- **No new token role** is created. Nothing outside §4.6's remap table changes.

### Verification

All ratios above are computed by `packages/ui/src/tokens/contrast.ts`, the same
engine the P18.02 gate uses, compositing over the light `surface-1` and
`surface-2` values §4.6 already defines. On approval, the change is data only:
`LIGHT_THEME_OVERRIDES` in `semantics.ts` is already structured to take these
eight roles, and P18.02 AC-4 then passes for both themes with no test change.

## Required to unblock

1. The light-theme values recorded in `VYRA_PRODUCT_EXPERIENCE.md` §4.6.
2. `LIGHT_THEME_OVERRIDES` in `packages/ui/src/tokens/semantics.ts` widened to
   match — it is already structured to take them, so this is a data change.
3. `P18.02` AC-4 then passes for both themes with no test change: the contrast
   engine already enumerates and checks both.

## Resolution

Accepted by the coordinator on 2026-08-27 with **Tier B (4.5:1)** exactly as
proposed. Applied:

1. **`packages/ui/src/tokens/primitives.ts`** — five light-theme status inks
   added to the `LIGHT` group (`light-status-{success,warning,danger,info,neutral}-text`),
   plus one lime step, `lime-800: #557510`, filling the gap the scale already
   left at 800. No other primitive value was touched.
2. **`packages/ui/src/tokens/semantics.ts`** — `LIGHT_THEME_OVERRIDES` widened to
   the eight roles. `accent-solid` moved from `lime-700` to `lime-800`;
   `text-on-accent` stays `#FFFFFF`. **No new semantic role was created** — every
   entry is a light-theme remap of a role that already existed.
3. **`packages/ui/src/tokens/contrast.ts`** — the status `-text` pairs and
   `accent-text` moved from the 3:1 icon line to the **4.5:1 body-text** line,
   for *both* themes. A status chip renders a word next to its icon, so the body
   line is the correct rule; the 3:1 line remains right for the `-fill` roles.
   `accent-text` gained a `surface-2` pair, which is the weaker of the two.
4. **`packages/ui/test/conformance.dom.test.tsx`** — the placeholder that
   recorded the gap became a real blocking gate: light must now report **0**
   failures, and the eight approved values are pinned to the exact ratios this
   ACR was approved on.

### Applied values

| Role | Light value | vs `surface-1` | vs `surface-2` |
|---|---|---|---|
| `status-success-text` | `#197E53` | 5.06:1 | 4.54:1 |
| `status-warning-text` | `#976508` | 5.02:1 | 4.51:1 |
| `status-danger-text` | `#E00300` | 5.02:1 | 4.51:1 |
| `status-info-text` | `#006DD7` | 5.04:1 | 4.52:1 |
| `status-neutral-text` | `#647179` | 5.02:1 | 4.51:1 |
| `status-active-text` | `#557510` *(lime-800)* | 5.33:1 | 4.79:1 |
| `status-identity-text` | `#6D28D9` *(violet-700, existing)* | 7.10:1 | 6.38:1 |
| `accent-text` | `#557510` *(lime-800)* | 5.33:1 | 4.79:1 |
| `text-on-accent` `#FFFFFF` on `accent-solid` `#557510` | — | 5.33:1 | — |

### Correction to the original recommendation

The version of this ACR first raised proposed keeping `accent-solid` at
`lime-700` and changing only the ink over it. That was **wrong**: no ink reaches
4.5:1 on `lime-700` (white 4.43, `ink-900` 4.42, `ink-950` 4.30, `lime-100`
4.05). Darkening the fill one step is the only fix that holds, which is why
`lime-800` exists. The approved table above reflects the correction.

### Dark theme

Unchanged and re-verified: **0 failures**, worst status pair 7.06:1, so raising
the bar to 4.5:1 cost carbon nothing. The dark values of all eight roles are
asserted identical to their canonical `SEMANTIC_TOKENS` entries.

### Note on §4.6

`VYRA_PRODUCT_EXPERIENCE.md` §4.6 still tabulates only the foundation roles.
The token layer is now ahead of it by these eight entries. Recording them in
§4.6 is the remaining documentation debt; the code is the executable authority
in the meantime and the contrast gate protects it.

## Execution state at the time of raising

The contrast engine, the §5.5 pair enumeration and the dark-theme conformance
were implemented and green (0 failures on carbon). Only the light-theme half was
stopped. No other `P18` story depended on `P18.02`, so `P18.03`–`P18.16`
proceeded while this was pending.
