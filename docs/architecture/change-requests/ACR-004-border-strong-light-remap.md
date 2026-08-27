# ARCHITECTURE CHANGE REQUEST 004 — `border-strong` has no light remap, so raised contrast erases the border

- **Raised by**: Wave 2 execution, story `P18.02` (AC-5)
- **Status**: `ACCEPTED — applied 2026-08-27`
- **Raised on**: 2026-08-27
- **Blocks**: nothing. `P18.02` completes without it.
- **Related**: `ACR-003` (same root cause — §4.6 remaps only the foundation)

---

## The defect

`VYRA_PRODUCT_EXPERIENCE.md` §4.3 defines three border weights:

| Role | Value | Light override in §4.6 |
|---|---|---|
| `border-subtle` | `rgba(255,255,255,0.06)` | yes — `rgba(8,9,10,0.08)` |
| `border-default` | `rgba(255,255,255,0.10)` | yes — `rgba(8,9,10,0.14)` |
| **`border-strong`** | **`rgba(255,255,255,0.18)`** | **no** |

§4.6 remaps the first two and omits the third. `border-strong` therefore keeps
its dark value — **white at 18%** — in the light theme, where it is composited
over `#FFFFFF` and `#F1F3F3`.

| Pair (light) | Ratio |
|---|---|
| `border-default` over `surface-1` | **1.36:1** |
| `border-strong` over `surface-1` | **1.01:1** |

`border-strong` is white on white. It is invisible.

## Why it matters more than a missing value

§23.x defines `prefers-contrast: more` as raising every border one step:

```
border-subtle  -> border-default
border-default -> border-strong
```

In the light theme that second step goes from a **visible** 1.36:1 border to an
**invisible** 1.01:1 one. Turning on high-contrast mode makes the interface
*less* legible, for precisely the users who asked for more contrast. §4.3 also
assigns `border-strong` to "hover, dragging, emphasis", so light-theme drag and
hover affordances lose their edge independently of the raised set.

This was found by the P18.02 AC-5 assertion that the raised set must be
evaluated rather than merely declared. Before that assertion, the override table
was never exercised and the defect was invisible to the suite.

## First recommendation — REJECTED

The initial proposal was `rgba(8,9,10,0.25)`, giving 1.79:1. It restored
*monotonicity* (1.36 → 1.79) but not *sufficiency*: 1.79:1 is still below WCAG
1.4.11's 3:1 for a boundary that identifies a component or a state. The
coordinator rejected it on that basis, and correctly — §4.3 assigns
`border-strong` to hover, dragging and emphasis, which are exactly the states
where the border is the identifying signal.

## Decision — ACCEPTED, applied

Hold light `border-strong` to the full **3:1** non-text contrast line.

| Role | Current (broken) | Applied light | Dark (unchanged) |
|---|---|---|---|
| `border-strong` | `rgba(255,255,255,0.18)` | **`rgba(8,9,10,0.45)`** | `rgba(255,255,255,0.18)` |

`0.45` is the **minimum** alpha that clears 3:1 on all five light surfaces —
0.44 fails on `surface-3`. Nothing above the requirement was taken.

### Measured — light, normal mode

| Surface | Before | After |
|---|---|---|
| `bg-base` `#F7F8F8` | 1.01:1 | **3.17:1** |
| `surface-1` `#FFFFFF` | 1.00:1 | **3.19:1** |
| `surface-2` `#F1F3F3` | 1.02:1 | **3.12:1** |
| `surface-3` `#E7EAEA` | 1.04:1 | **3.07:1** (worst case) |
| `surface-4` `#FFFFFF` | 1.00:1 | **3.19:1** |

### Measured — `prefers-contrast: more`

The raised chain is `border-subtle → border-default → border-strong`. It must
never descend:

| Theme | Surface | subtle → default → strong |
|---|---|---|
| light | `bg-base` | 1.19 → 1.36 → **3.17** |
| light | `surface-1` | 1.19 → 1.36 → **3.19** |
| light | `surface-2` | 1.19 → 1.36 → **3.12** |
| light | `surface-3` | 1.19 → 1.35 → **3.07** |
| light | `surface-4` | 1.19 → 1.36 → **3.19** |
| dark | `bg-base` | 1.12 → 1.25 → 1.62 |
| dark | `surface-1` | 1.14 → 1.29 → 1.69 |
| dark | `surface-2` | 1.17 → 1.32 → 1.76 |
| dark | `surface-3` | 1.18 → 1.35 → 1.78 |
| dark | `surface-4` | 1.20 → 1.37 → 1.79 |

Monotonically increasing in **both** themes, at **every** surface. Requirement:
`prefers-contrast: more` can never reduce or remove a functional border.

### Dark theme impact

**None.** No dark value changed. Dark `border-strong` remains
`rgba(255,255,255,0.18)` at 1.62–1.79:1.

Stated plainly: dark `border-strong` is **also below 3:1**. The same WCAG 1.4.11
argument applies to it. It is left alone because this ACR's approved scope was
explicitly the light theme and because carbon is the canonical, visually
approved theme — raising it is a change to approved identity, not a defect fix,
and it does not have the light theme's disqualifying property of being
*invisible* or of *inverting* under raised contrast. **Recorded as the residual
item**; closing it needs its own decision.

### Identity impact

- **No new token role.** `border-strong` already existed; only its light value
  was supplied, which is what §4.6 should have carried from the start.
- **No new primitive.** The value is a literal `rgba`, matching how
  `border-subtle` and `border-default` are already expressed in light.
- **No hue introduced.** The ink is the same `8,9,10` the other two light border
  weights use. Composited it reads as neutral grey — `#909091` on `surface-1`,
  `#838585` on `surface-3`.
- **lime and violet untouched.** Dark untouched. Nothing outside this one
  override changed.

- **No new token role.** `border-strong` already exists; only its light value is
  supplied.
- **No dark value changes.** Carbon is untouched.
- Borders are not held to 3:1: they are decorative separators under WCAG 1.4.11,
  as recorded in `contrast.ts`. The requirement here is *monotonicity*, not a
  fixed minimum.

## Applied

1. **`packages/ui/src/tokens/semantics.ts`** — one `LIGHT_THEME_OVERRIDES` entry:
   `'border-strong': literal('rgba(8,9,10,0.45)')`.
2. **`packages/ui/src/tokens/contrast.ts`** — `border-strong` is now an
   enumerated contrast pair against all five surfaces at 3:1. `ContrastPair`
   gained an optional `themes` field so the obligation can be light-only;
   `checkContrast` honours it. `border-subtle` and `border-default` remain
   unenumerated — a 6%/8% separator is decorative and WCAG 1.4.11 exempts it.
3. **`packages/ui/test/conformance.dom.test.tsx`** — the characterisation test
   that pinned the defect is replaced by the real assertion, and the
   `prefers-contrast: more` monotonicity invariant is now **unscoped**: every
   role in `HIGH_CONTRAST_OVERRIDES`, every surface, both themes. That
   invariant is what found this defect; it is no longer narrowed around it.
4. **`packages/ui/styles/tokens.css`** — regenerated.
5. **`docs/product/VYRA_PRODUCT_EXPERIENCE.md`** §4.6 — now tabulates
   `border-strong` alongside the ACR-003 values, closing the documentation
   divergence.

## Residual

Dark `border-strong` at 1.62–1.79:1 is below the same 3:1 line. Out of scope
here by decision, not by oversight. See "Dark theme impact" above.
