import type { ProviderRef, VoiceCloneKind, VoiceCloneStatus, VoiceVerificationState } from '@vyra/contracts';

/**
 * Repository ports for `voice-identity` (module 6). Framework- and
 * driver-free (architecture.md §4.1 rule 3).
 */

export interface VoiceCloneRecord {
  id: string;
  tenantId: string;
  providerRef: ProviderRef | null;
  kind: VoiceCloneKind;
  status: VoiceCloneStatus;
  consentId: string;
  verificationState: VoiceVerificationState;
  revocationPropagationState: 'pending' | 'succeeded' | 'failed' | null;
  revocationAttempts: number;
  revocationLastError: string | null;
  /** ADR-0037 (P22.09) — the identity-asset list's own timeline column. */
  createdAt: Date;
}

export interface VoiceCloneRepository {
  findById(tenantId: string, id: string): Promise<VoiceCloneRecord | null>;
  findMostRecentForTenant(tenantId: string): Promise<VoiceCloneRecord | null>;
  findByConsentId(tenantId: string, consentId: string): Promise<VoiceCloneRecord | null>;
  insertDraft(record: {
    id: string;
    tenantId: string;
    kind: VoiceCloneKind;
    consentId: string;
  }): Promise<VoiceCloneRecord>;
  setStatus(tenantId: string, id: string, status: VoiceCloneStatus): Promise<void>;
  applyProviderRef(tenantId: string, id: string, providerRef: ProviderRef): Promise<void>;
  /**
   * FF-12 — the ONLY write path for `status`+`verification_state` together.
   * `domain/clone-state-mapper.ts` is the only caller (P5.08 AC-1).
   */
  applyProviderState(
    tenantId: string,
    id: string,
    fields: { status: VoiceCloneStatus; verificationState: VoiceVerificationState },
  ): Promise<void>;
  applyRevocationPropagation(
    tenantId: string,
    id: string,
    fields: {
      revocationPropagationState: 'pending' | 'succeeded' | 'failed';
      revocationAttempts: number;
      revocationLastError: string | null;
    },
  ): Promise<void>;
  isConsentActive(tenantId: string, consentId: string): Promise<boolean>;
}

export interface VoiceCloneAuditWriter {
  write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

/**
 * FR-NT01 "Voice Clone ready" (P16.06 AC-1). MVP has one portal user per
 * tenant (`prd.md` §12.2), so the recipient is that tenant's `membership`
 * row — domain-authority resolution, never an arbitrary/first user.
 */
export interface VoiceCloneNotifier {
  notifyReady(entry: { tenantId: string; cloneId: string; correlationId: string | null }): Promise<void>;
}

export interface VoiceCloneRepositories {
  clones: VoiceCloneRepository;
  audit: VoiceCloneAuditWriter;
  notifications: VoiceCloneNotifier;
}

export const VOICE_CLONE_UNIT_OF_WORK = Symbol('VOICE_CLONE_UNIT_OF_WORK');
export const VOICE_PROVIDER = Symbol('VOICE_PROVIDER');

export interface VoiceCloneUnitOfWork {
  run<T>(tenantId: string, fn: (repos: VoiceCloneRepositories) => Promise<T>): Promise<T>;
}
