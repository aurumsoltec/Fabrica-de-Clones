import { z } from 'zod';
import { digitalTwinStatusSchema } from './digital-twin';
import { voiceCloneKindSchema, voiceCloneStatusSchema, voiceVerificationStateSchema } from './voice-clone';

/** `GET /digital-twin/status` — `api-contracts.md` §3.5: "twin + voice state." */
export const digitalTwinAndVoiceStatusSchema = z.object({
  twin: z
    .object({
      status: digitalTwinStatusSchema,
      engine: z.string().nullable(),
    })
    .nullable(),
  voice: z
    .object({
      status: voiceCloneStatusSchema,
      kind: voiceCloneKindSchema,
      verificationState: voiceVerificationStateSchema,
    })
    .nullable(),
});
export type DigitalTwinAndVoiceStatus = z.infer<typeof digitalTwinAndVoiceStatusSchema>;
