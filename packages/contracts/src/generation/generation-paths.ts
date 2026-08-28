import { z } from 'zod';

/**
 * The declared home for generation-path idempotency declarations (P7.09,
 * FF-28) — mirrors `events/domain-event.ts`'s P1.04 AC-3 pattern: fixing
 * *where* a registry lives before anything populates it, so the epic that
 * adds real generation paths (P11) cannot invent a second place to declare
 * one, or skip declaring one at all.
 *
 * `architecture.md` §7 fixes two generation idempotency surfaces:
 * `sha256(scriptVersionId + voiceCloneId + params)` for voice synthesis and
 * `sha256(attemptId)` for video render, each enforced by a real unique index
 * (ADR-0030) rather than this epic's own generic `idempotency_key` table —
 * "enforced by the P7.05 table" (P7.09 AC-2) means enforced by the same
 * database-constraint mechanism P7.05 established, not literally that one
 * table. This closed set is what makes a made-up surface name detectable as
 * an ad hoc string rather than a real, enforced key (AC-2).
 */
export const GENERATION_IDEMPOTENCY_SURFACES = ['voice-synthesis', 'video-render'] as const;
export type GenerationIdempotencySurface = (typeof GENERATION_IDEMPOTENCY_SURFACES)[number];
export const generationIdempotencySurfaceSchema = z.enum(GENERATION_IDEMPOTENCY_SURFACES);

/**
 * One generation path's declaration. FF-28 (P7.09) enumerates this array —
 * every generation path in the codebase must appear here, naming which
 * `architecture.md` §7 surface enforces its idempotency key (AC-1, AC-2).
 */
export interface GenerationPathDeclaration {
  /** A stable, human-readable name for the path, named in a FF-28 violation. */
  name: string;
  idempotencySurface: GenerationIdempotencySurface;
}

/**
 * Empty by design until P11. Declaring a generation path here — rather than
 * beside its handler — is what keeps FF-28 able to enumerate every one
 * without also having to know where each handler lives.
 */
export const GENERATION_PATHS: readonly GenerationPathDeclaration[] = [];
