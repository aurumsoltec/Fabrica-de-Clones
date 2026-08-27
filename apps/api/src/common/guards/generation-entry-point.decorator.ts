import { SetMetadata } from '@nestjs/common';

/**
 * FF-30 (P5.07) — the enumeration primitive: "generation entry points are
 * enumerable from code rather than from a maintained list" (AC-1).
 *
 * Every method that reaches a `VideoProvider`/`VoiceProvider` submission
 * must carry both decorators, paired, exactly the way `@Guard` pairs with an
 * HTTP verb decorator for FF-17 (P3.07):
 *
 * ```ts
 * @GenerationEntryPoint('video')
 * @ConsentGuarded()
 * async submitRender(...) {
 *   await this.consentGuard.assertGenerationAllowed(tenantId, ownerId, 'video');
 *   // ...
 * }
 * ```
 *
 * `scripts/fitness/lib/generation-entry-point.mjs` scans for
 * `@GenerationEntryPoint` and fails naming the method when
 * `@ConsentGuarded()` is not declared beside it (P5.07 AC-2). No generation
 * entry point exists yet — this epic ships the primitive P11 must consume
 * (epic-P5.md NG1) — so today's real tree has zero matches, which is a
 * vacuously passing, correctly-empty enumeration, not a disabled check;
 * `test/architecture/ff-30.test.mjs` proves the mechanism itself catches a
 * seeded unguarded entry point.
 */
export const GENERATION_ENTRY_POINT_KEY = 'vyra:generationEntryPoint';
export type GenerationEntryPointKind = 'voice' | 'video';

export const GenerationEntryPoint = (kind: GenerationEntryPointKind): MethodDecorator =>
  SetMetadata(GENERATION_ENTRY_POINT_KEY, { kind });

/** Declares (for the static check) that this method calls the consent guard before submission. */
export const CONSENT_GUARDED_KEY = 'vyra:consentGuarded';
export const ConsentGuarded = (): MethodDecorator => SetMetadata(CONSENT_GUARDED_KEY, true);
