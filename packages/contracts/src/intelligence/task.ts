import { z } from 'zod';

/**
 * Intelligence task taxonomy — `intelligence-engine.md` §2 (P10.05, P10.06).
 *
 * Fixed exactly as specified: no task exists outside this list (P10.05
 * "Out of scope" note reserves inventing a task for nowhere — the catalogue
 * is closed). `TASK_EMBEDDING` is declared for policy-catalogue completeness
 * (`model_policy` carries a row for it) even though P9 already calls
 * `IntelligenceProvider.embed` directly; P10 does not re-implement it.
 */
export const TASK_NAMES = [
  'TASK_IDEA_GENERATION',
  'TASK_BRIEF_GENERATION',
  'TASK_SCRIPT_GENERATION',
  'TASK_SCRIPT_REVIEW',
  'TASK_CAPTION_GENERATION',
  'TASK_BRAND_COMPLIANCE',
  'TASK_EMBEDDING',
] as const;
export const taskNameSchema = z.enum(TASK_NAMES);
export type TaskName = z.infer<typeof taskNameSchema>;

/** `ModelPolicy`'s quality dimension — `intelligence-engine.md` §3. Open-ended by design; 'standard' is the only seeded default. */
export const qualityProfileSchema = z.string().min(1);
export type QualityProfile = z.infer<typeof qualityProfileSchema>;

/** The three routing tiers — `intelligence-engine.md` §3. Opaque keys, never a vendor model id (FF-09). */
export const MODEL_REF_TIERS = ['default', 'secondary', 'escalation'] as const;
export const modelRefTierSchema = z.enum(MODEL_REF_TIERS);
export type ModelRefTier = z.infer<typeof modelRefTierSchema>;
