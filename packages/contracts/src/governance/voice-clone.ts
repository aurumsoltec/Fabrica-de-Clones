import { z } from 'zod';

/** Voice Clone lifecycle and verification — `workflows-state-machines.md` §4 (P5.05). */
export const VOICE_CLONE_KINDS = ['INSTANT', 'PROFESSIONAL'] as const;
export const voiceCloneKindSchema = z.enum(VOICE_CLONE_KINDS);
export type VoiceCloneKind = z.infer<typeof voiceCloneKindSchema>;

export const VOICE_CLONE_STATUSES = [
  'draft',
  'awaiting_verification',
  'training',
  'ready',
  'suspended',
  'revoked',
  'failed',
] as const;
export const voiceCloneStatusSchema = z.enum(VOICE_CLONE_STATUSES);
export type VoiceCloneStatus = z.infer<typeof voiceCloneStatusSchema>;

/**
 * `not_required` — IVC has no verification step. `pending`/`verified`/`failed`
 * — PVC's provider-side owner verification (I-VC1, FF-12). Written only by
 * the provider adapter's state mapper, never by a use case.
 */
export const VOICE_VERIFICATION_STATES = ['not_required', 'pending', 'verified', 'failed'] as const;
export const voiceVerificationStateSchema = z.enum(VOICE_VERIFICATION_STATES);
export type VoiceVerificationState = z.infer<typeof voiceVerificationStateSchema>;

export const createVoiceCloneRequestSchema = z.object({
  tenantId: z.string().uuid(),
  consentId: z.string().uuid(),
  kind: voiceCloneKindSchema,
  displayName: z.string().min(1),
  sampleAssetRefs: z.array(z.string().min(1)).min(1),
});
export type CreateVoiceCloneRequest = z.infer<typeof createVoiceCloneRequestSchema>;
