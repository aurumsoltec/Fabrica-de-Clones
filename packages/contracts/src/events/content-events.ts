/**
 * Domain event payloads for the P8 workflow engine — `architecture.md` §6,
 * `workflows-state-machines.md` §2.2 (P8.10).
 *
 * `DomainEventPayloads` starts as an empty interface in `domain-event.ts`
 * "until P8"; this module is that registration, via TypeScript declaration
 * merging so `PayloadOf<'ScriptApproved'>` resolves to a real shape instead
 * of `unknown`. Every event name here matches `DOMAIN_EVENT_NAMES` verbatim —
 * a name typo would fail `domainEventNameSchema.parse` at emission time
 * (`writeDomainEvent`, P7.01), not silently pass through as `unknown`.
 */

declare module './domain-event' {
  interface DomainEventPayloads {
    // ── T01-T07 — request to script review ──────────────────────────────
    ContentRequested: {
      requestId: string;
      contentItemId: string;
      objective: string;
      channel: string;
    };
    BriefingGenerated: {
      requestId: string;
      briefingId: string;
      contentItemId: string;
    };
    ScriptGenerated: {
      contentItemId: string;
      scriptId: string;
      versionNumber: number;
    };
    ScriptApproved: {
      contentItemId: string;
      scriptId: string;
      approvedBy: 'portal_user' | 'system';
    };
    ScriptRejected: {
      contentItemId: string;
      scriptId: string;
      reason: string;
    };

    // ── T08-T12, T11a-c — generation and ingestion ──────────────────────
    UsageReserved: {
      contentItemId: string;
      reservationId: string;
      seconds: number;
    };
    VoiceGenerated: {
      contentItemId: string;
      attemptId: string;
    };
    RenderRequested: {
      contentItemId: string;
      attemptId: string;
      providerJobId: string;
    };
    RenderCompleted: {
      contentItemId: string;
      attemptId: string;
      producedDurationSeconds: number;
    };
    UsageCommitted: {
      generationAttemptId: string;
      seconds: number;
    };
    ProviderCostRecorded: {
      generationAttemptId: string;
      provider: string;
      /** A decimal string, never a JS number — never a `bigint` either (JSON has neither). */
      amountMicros: string | null;
      currency: string;
    };
    RenderFailed: {
      contentItemId: string;
      attemptId: string;
      failureClass: string;
    };
    UsageReleased: {
      reservationId: string;
      reasonCode: string;
    };
    MediaIngested: {
      contentItemId: string;
      attemptId: string;
      mediaAssetId: string;
    };
    MediaIngestionFailed: {
      contentItemId: string;
      attemptId: string;
      providerAssetRef: string;
    };

    // ── T13-T16 — QA and approval ────────────────────────────────────────
    QAPassed: {
      contentItemId: string;
      attemptId: string;
      reviewerId: string;
    };
    QAFailed: {
      contentItemId: string;
      attemptId: string;
      reviewerId: string;
      reason: string;
    };
    VideoApproved: {
      contentItemId: string;
      approvedBy: 'portal_user' | 'system';
    };
    VideoRejected: {
      contentItemId: string;
      reason: string;
    };

    // ── T17-T23 — scheduling, publication and terminal states ───────────
    PublicationScheduled: {
      contentItemId: string;
      publicationId: string;
      channelId: string;
      scheduledFor: string;
    };
    PublicationCompleted: {
      contentItemId: string;
      publicationId: string;
      externalPostId: string;
    };
    PublicationFailed: {
      contentItemId: string;
      publicationId: string;
      errorClass: string;
    };
  }
}

// A `declare module` augmentation has no runtime output; this export makes
// the file's side effect (the merge) reachable from an `import` statement
// rather than relying on `include` picking up an otherwise-unimported file.
export {};
