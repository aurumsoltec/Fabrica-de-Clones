import { AUTH_ICONS, Icon, VyraLockup, translate } from '@vyra/ui';
import { AuthArtwork } from './auth-artwork';

/**
 * §31.1's brand story — the left half of the pre-auth composition.
 *
 * Static and non-interactive, so it stays a server component and adds nothing
 * to the login route's client bundle. It sits before the card in DOM order
 * because that is also its visual order (§8.4 — reading order and visual order
 * agree); nothing in it is focusable, so the first Tab from the page still
 * lands on the email field.
 *
 * The headline is a `<p>`, not a heading: the page's one `<h1>` is the card's
 * "Entrar na VYRA", which is what the screen is *for*. Marketing copy above a
 * form should not outrank the form in the heading outline.
 */
const BENEFITS = [
  { icon: 'benefit-generate', title: 'auth.benefitGenerateTitle', body: 'auth.benefitGenerateBody' },
  { icon: 'benefit-edit', title: 'auth.benefitEditTitle', body: 'auth.benefitEditBody' },
  { icon: 'benefit-measure', title: 'auth.benefitMeasureTitle', body: 'auth.benefitMeasureBody' },
] as const;

export function AuthBrandStory() {
  return (
    <section className="vyra-auth-story">
      <AuthArtwork />

      <div className="vyra-auth-story-content">
        <VyraLockup label="VYRA" />

        <p className="vyra-auth-headline">
          {translate('auth.brandHeadlineLead')}{' '}
          <span className="vyra-auth-headline-accent">{translate('auth.brandHeadlineAccent')}</span>
        </p>

        <p className="vyra-auth-sub">{translate('auth.brandSubheadline')}</p>

        <ul className="vyra-auth-benefits">
          {BENEFITS.map((benefit) => (
            <li className="vyra-auth-benefit" key={benefit.icon}>
              <span className="vyra-auth-benefit-icon">
                <Icon glyph={AUTH_ICONS[benefit.icon]!} size={24} />
              </span>
              <div>
                <p className="vyra-auth-benefit-title">{translate(benefit.title)}</p>
                <p className="vyra-auth-benefit-body">{translate(benefit.body)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
