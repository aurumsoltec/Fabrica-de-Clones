# ARCHITECTURE CHANGE REQUEST 004 — `border-strong` has no light remap, so raised contrast erases the border

- **Raised by**: Wave 2 execution, story `P18.02` (AC-5)
- **Status**: `PROPOSED — pending approval` (non-blocking)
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

## Recommendation (minimal) — PROPOSED, pending approval

Add one `LIGHT_THEME_OVERRIDES` entry, continuing the ink-on-light progression
§4.6 already establishes for the other two weights:

| Role | Dark (unchanged) | Proposed light | vs `surface-1` | vs `surface-2` |
|---|---|---|---|---|
| `border-strong` | `rgba(255,255,255,0.18)` | **`rgba(8,9,10,0.25)`** | 1.79:1 | 1.77:1 |

(`border-default` for comparison: 1.36:1 over both surfaces.)

The alpha follows the ratio the existing pair uses: dark steps 0.06 → 0.10 →
0.18 scale by ×1.8 at the last step; light steps 0.08 → 0.14 → **0.25** apply the
same factor. The result is monotonic with `border-default` (1.36 → 1.79), which
is the property AC-5 actually needs.

- **No new token role.** `border-strong` already exists; only its light value is
  supplied.
- **No dark value changes.** Carbon is untouched.
- Borders are not held to 3:1: they are decorative separators under WCAG 1.4.11,
  as recorded in `contrast.ts`. The requirement here is *monotonicity*, not a
  fixed minimum.

## Why it is not applied

The coordinator's approval of ACR-003 covered a specific scope — seven
`status-*-text` roles, `accent-text`, and the `accent-solid` / `text-on-accent`
pair — with the instruction that the change be strictly minimal and that no
other palette value be retouched. `border-strong` is outside that scope, so it
is raised here rather than folded silently into the ACR-003 commit.

## Current state

The defect is **pinned by a characterisation test** in
`packages/ui/test/conformance.dom.test.tsx` which asserts the broken value and
this ACR's `PROPOSED` status. The defect cannot be forgotten, and fixing it
forces that test to be updated deliberately.

`P18.02` AC-5 is satisfied without this change: the raised set *is* included in
the contrast test, which is what the AC requires. The monotonicity invariant is
asserted for the text roles and documented as excluded for the border roles.

## Required to unblock

1. Approval of the `rgba(8,9,10,0.25)` value, or an alternative.
2. `VYRA_PRODUCT_EXPERIENCE.md` §4.6 extended to tabulate `border-strong`.
3. One entry added to `LIGHT_THEME_OVERRIDES`; the characterisation test above
   flipped to the monotonicity assertion.
