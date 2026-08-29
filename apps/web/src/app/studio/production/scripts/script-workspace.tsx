'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ScriptEditor, scriptSchema, countSpokenWords } from '@vyra/ui/editor';
import {
  Button,
  Banner,
  EmptyState,
  translate,
  CONTENT_ITEM_STATE,
} from '@vyra/ui';
import { updateStudioScriptAction, takeOverScriptAction, releaseScriptAction } from '../../../actions/studio-actions';
import { toPlainText, toVyraDocument } from '../../../../lib/script-document-bridge';
import { VersionRail, type ScriptRevisionSummary, type GenerationAttemptRef } from './version-rail';

/**
 * P22.02 — the script workspace's §25.3 three-pane `L-workspace`: the
 * context pane, the `P19.07` editor canvas, and the inspector. `ScriptEditor`
 * itself already owns autosave/save-error/read-only (P19.07 AC-5) — this
 * component is the surrounding experience, not a second autosave
 * implementation (AC-2's "this is the only autosaving surface").
 */

export interface ScriptWorkspaceProps {
  tenantId: string;
  contentItemId: string;
  initialBody: string;
  initialWordCount: number;
  initialEstimatedDurationSeconds: number;
  wordsPerMinute: number;
  versionNumber: number;
  contentItemState: string;
  provenance: { retrievalTraceId: string | null } | null;
  readOnly: boolean;
  revisions: readonly ScriptRevisionSummary[];
  maxScriptRevisions: number;
  /** P22.02 AC-6 — the single-writer lock's current holder; `null` means unlocked, present only when `readOnly` was forced by someone else holding it. */
  lockedBy: string | null;
  /** P22.03 AC-5 — relayed straight through to `VersionRail`; omitted when the caller has not loaded it. */
  generationAttempts?: readonly GenerationAttemptRef[];
}

const EDITABLE_STATES: ReadonlySet<string> = new Set([
  CONTENT_ITEM_STATE.scripting,
  CONTENT_ITEM_STATE.scriptReview,
  CONTENT_ITEM_STATE.revisionRequested,
]);

export function ScriptWorkspace({
  tenantId, contentItemId, initialBody, initialWordCount, initialEstimatedDurationSeconds,
  wordsPerMinute, versionNumber, contentItemState, provenance, readOnly, revisions, maxScriptRevisions, lockedBy,
  generationAttempts,
}: ScriptWorkspaceProps) {
  const router = useRouter();
  const [spokenWords, setSpokenWords] = useState(initialWordCount);
  const [estimatedSeconds, setEstimatedSeconds] = useState(initialEstimatedDurationSeconds);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lockActionError, setLockActionError] = useState<string | null>(null);
  const [lockActionPending, setLockActionPending] = useState(false);

  const editable = !readOnly && EDITABLE_STATES.has(contentItemState);

  async function handleTakeOver() {
    setLockActionPending(true);
    const result = await takeOverScriptAction(tenantId, contentItemId);
    setLockActionPending(false);
    if (result.error) { setLockActionError(result.error); return; }
    router.refresh();
  }

  async function handleRelease() {
    setLockActionPending(true);
    const result = await releaseScriptAction(tenantId, contentItemId);
    setLockActionPending(false);
    if (result.error) { setLockActionError(result.error); return; }
    router.refresh();
  }

  async function handleSave(document: unknown): Promise<void> {
    // AC-3 — the schema-aware spoken-word count (excludes `direction`/`broll`),
    // computed here from the editor's own live JSON so the estimate updates
    // on every autosave without a second, server-side document parser.
    try {
      const node = scriptSchema().nodeFromJSON(document as Record<string, unknown>);
      const words = countSpokenWords(node);
      setSpokenWords(words);
      // Provisional — shown immediately, before the round trip below
      // confirms the server-recomputed figure (AC-3's "recalculates live").
      setEstimatedSeconds(Math.round((words / wordsPerMinute) * 60));
    } catch {
      // A transient, not-yet-schema-complete document mid-edit — the last
      // good estimate stays on screen rather than flashing to zero.
    }

    const plainBody = toPlainText(document);
    const result = await updateStudioScriptAction(tenantId, contentItemId, plainBody);
    if (result.error) {
      setSaveError(result.error);
      throw new Error(result.error); // ScriptEditor's own save-error UI (P19.07 AC-5) — the buffer stays.
    }
    setSaveError(null);
    if (result.estimatedDurationSeconds !== undefined) setEstimatedSeconds(result.estimatedDurationSeconds);
  }

  const minutes = Math.floor(estimatedSeconds / 60);
  const seconds = estimatedSeconds % 60;

  return (
    <div className="vyra-script-workspace" data-layout="L-workspace">
      <aside className="vyra-script-workspace-context" aria-label={translate('scriptWorkspace.contextPaneLabel')}>
        <h2 className="vyra-type-heading-sm">{translate('scriptWorkspace.contextPaneLabel')}</h2>
        <p className="vyra-type-body-sm">{translate('scriptWorkspace.versionLabel', undefined, { version: versionNumber })}</p>
        {provenance?.retrievalTraceId ? (
          <a className="vyra-type-body-sm" href={`/studio/knowledge/trace?tenantId=${tenantId}&traceId=${provenance.retrievalTraceId}`}>
            {translate('scriptWorkspace.viewKnowledgeUsed')}
          </a>
        ) : (
          <p className="vyra-type-body-sm">{translate('scriptWorkspace.noKnowledgeUsed')}</p>
        )}
      </aside>

      <div className="vyra-script-workspace-canvas">
        {lockActionError && <Banner scope="region" tone="error" message={lockActionError} />}
        {readOnly && lockedBy ? (
          <Banner
            scope="region"
            tone="warning"
            message={translate('scriptWorkspace.lockedByOther', undefined, { holder: lockedBy })}
            action={{ label: translate('scriptWorkspace.takeOver'), onAction: () => void handleTakeOver() }}
          />
        ) : (
          !editable && (
            <Banner scope="region" tone="warning" message={translate('scriptWorkspace.readOnlyReason', undefined, { state: contentItemState })} />
          )
        )}
        {editable && (
          <Button variant="secondary" disabled={lockActionPending} onClick={() => void handleRelease()}>
            {translate('scriptWorkspace.releaseLock')}
          </Button>
        )}
        {saveError && <Banner scope="region" tone="error" message={translate('scriptWorkspace.saveErrorBanner')} />}
        <ScriptEditor
          initialDocument={toVyraDocument(initialBody)}
          onSave={handleSave}
          readOnly={!editable}
        />
      </div>

      <aside className="vyra-script-workspace-inspector" aria-label={translate('scriptWorkspace.inspectorLabel')}>
        <h2 className="vyra-type-heading-sm">{translate('scriptWorkspace.inspectorLabel')}</h2>

        <VersionRail revisions={revisions} maxScriptRevisions={maxScriptRevisions} generationAttempts={generationAttempts} />

        <section aria-label={translate('scriptWorkspace.runtimeEstimateLabel')}>
          <h3 className="vyra-type-label-md">{translate('scriptWorkspace.runtimeEstimateLabel')}</h3>
          <p className="vyra-type-heading-md vyra-type-mono-sm">
            {minutes}:{String(seconds).padStart(2, '0')}
          </p>
          <p className="vyra-type-body-sm">{translate('editor.wordCount', undefined, { count: spokenWords })}</p>
        </section>

        <section aria-label={translate('scriptWorkspace.brandComplianceLabel')}>
          <h3 className="vyra-type-label-md">{translate('scriptWorkspace.brandComplianceLabel')}</h3>
          {/* No brand-compliance checker exists yet (T05's `brandCompliancePassed` is a caller-asserted
              stand-in, not a stored, quotable result) — an absent-by-design state rather than a fabricated one. */}
          <EmptyState kind="absent-by-design" title={translate('scriptWorkspace.brandComplianceAbsentTitle')} body={translate('scriptWorkspace.brandComplianceAbsentBody')} />
        </section>

        <Button type="button" variant="primary" disabled disabledReason={translate('scriptWorkspace.submitDisabledReason')}>
          {translate('scriptWorkspace.submitForApproval')}
        </Button>
      </aside>
    </div>
  );
}
