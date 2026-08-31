/**
 * §31.1's decorative artwork — the tilted product frame with its three content
 * cards, and the particle wave beneath the brand story.
 *
 * These are crops of the approved reference, used with the owner's explicit
 * authorisation, rather than a reconstruction. The earlier HTML rebuild is
 * what made the case for it: the frame and the wave were approximable, but the
 * three content cards carry photographic thumbnails that cannot be rebuilt
 * from markup, and rendering them as empty gradient tiles read as placeholder
 * rather than product. A crop is the honest way to ship artwork that was drawn
 * rather than derived.
 *
 * What is *not* rasterised, and must never be: the headline, the subheadline,
 * the benefits, and every part of the form. Only decoration lives here. Both
 * crops were repaired before export so no glyph from the reference survives
 * inside them — `login-hero.webp` has the headline and subheadline tails that
 * overhung its left edge cloned out.
 *
 * Positions are the fractions the artwork occupies in the reference, so the
 * composition holds as the column resizes. The region is `aria-hidden` and
 * inert: it says nothing the brand story beside it does not already say.
 */
export function AuthArtwork() {
  return (
    <>
      {/* Decorative crops with empty alt text: next/image would wrap a fixed
          static asset that needs no loader, no sizing pass and no optimisation. */}
      <img className="vyra-auth-hero" src="/vyra/auth/login-hero.webp" alt="" aria-hidden />
      <img className="vyra-auth-wave" src="/vyra/auth/login-wave.webp" alt="" aria-hidden />
    </>
  );
}
