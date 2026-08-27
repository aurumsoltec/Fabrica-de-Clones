import { z } from 'zod';

/** Digital Twin lifecycle — `workflows-state-machines.md` §3 (P5.04). */
export const DIGITAL_TWIN_STATUSES = [
  'draft',
  'provisioning',
  'active',
  'suspended',
  'revoked',
  'failed',
] as const;
export const digitalTwinStatusSchema = z.enum(DIGITAL_TWIN_STATUSES);
export type DigitalTwinStatus = z.infer<typeof digitalTwinStatusSchema>;

export const provisionDigitalTwinRequestSchema = z.object({
  tenantId: z.string().uuid(),
  consentId: z.string().uuid(),
  displayName: z.string().min(1),
});
export type ProvisionDigitalTwinRequest = z.infer<typeof provisionDigitalTwinRequestSchema>;
