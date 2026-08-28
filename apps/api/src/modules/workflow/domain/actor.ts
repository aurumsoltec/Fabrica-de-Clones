import type { Role } from '@vyra/security';

/**
 * The transition-triggering actor — `workflows-state-machines.md` §2.2's
 * "A" column. `system` covers every transition the engine itself drives
 * (a poll, a reconciler, a queue consumer) with no human session behind it;
 * `user` is a resolved session, the same shape `CurrentActor` (`common/auth`)
 * already exposes to every other module's controllers.
 */
export type TransitionActor =
  | { readonly kind: 'system' }
  | {
      readonly kind: 'user';
      readonly userId: string;
      readonly type: 'portal' | 'internal';
      readonly roles: readonly Role[];
      /** Set on a portal session; null for an internal one. */
      readonly tenantId: string | null;
    };

export const SYSTEM_ACTOR: TransitionActor = { kind: 'system' };

export const isSystemActor = (actor: TransitionActor): actor is { kind: 'system' } => actor.kind === 'system';
