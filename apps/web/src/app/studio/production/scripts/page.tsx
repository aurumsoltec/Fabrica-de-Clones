import { cookies } from 'next/headers';
import { Card, Banner, StatusChip, translate, CONTENT_ITEM_STATE } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope, getSession } from '../../../../lib/session';
import { lockScriptAction } from '../../../actions/studio-actions';
import { ScriptWorkspace } from './script-workspace';
import type { ScriptRevisionSummary, GenerationAttemptRef } from './version-rail';

/** P15.22/FF-17 — `GET /studio/content-items` is `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-script` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioContentItemView {
  id: string;
  state: string;
  currentScriptId: string | null;
  updatedAt: string;
}

interface ScriptDetail {
  contentItemId: string;
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  wordsPerMinute: number;
  maxScriptRevisions: number;
  revisions: ScriptRevisionSummary[];
  provenance: { retrievalTraceId: string | null } | null;
  scriptLockedBy: string | null;
  scriptLockedAt: string | null;
}

/**
 * P22.02 — the script workspace (§25.3). Which items sit in `SCRIPT_REVIEW`
 * binds to `GET /studio/content-items?tenantId=&state=` (`api-contracts.md`
 * §4); selecting one loads the full workspace over `GET /studio/
 * content-items/{id}/script?tenantId=` (ADR-0036/0037).
 */
export default async function StudioScriptsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; scriptItemId?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());

  const tenantOptions = await TenantOptions(cookieHdr);

  let items: StudioContentItemView[] = [];
  let loadError: string | null = null;
  if (tenantId) {
    const query = new URLSearchParams({ tenantId, state: CONTENT_ITEM_STATE.scriptReview });
    try {
      const result = await apiCall<{ data: StudioContentItemView[] }>('GET', `/studio/content-items?${query.toString()}`, {
        cookieHeader: cookieHdr,
      });
      items = result.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  let script: ScriptDetail | null = null;
  let selectedItemState: string | null = null;
  let scriptError: string | null = null;
  let workspaceReadOnly = false;
  let generationAttempts: GenerationAttemptRef[] | undefined;
  if (tenantId && params.scriptItemId) {
    selectedItemState = items.find((i) => i.id === params.scriptItemId)?.state ?? null;
    try {
      const query = new URLSearchParams({ tenantId });
      const result = await apiCall<ScriptDetail>(
        'GET',
        `/studio/content-items/${params.scriptItemId}/script?${query.toString()}`,
        { cookieHeader: cookieHdr },
      );
      script = result.body;

      // P22.02 AC-6 — opening an unlocked (or already-self-held) script
      // implies "I want to edit it": acquire the lock so a second operator
      // opening it a moment later correctly sees it as held. A script
      // locked by someone else is never attempted — that operator's own
      // "Take over" is the only way to cross it.
      const session = await getSession();
      if (session && (script.scriptLockedBy === null || script.scriptLockedBy === session.userId)) {
        const lockResult = await lockScriptAction(tenantId, script.contentItemId);
        workspaceReadOnly = lockResult.error !== null;
      } else {
        workspaceReadOnly = true;
      }

      // P22.03 AC-5 — best-effort: a missing/failed fetch here just leaves
      // the rail without generation markers, never blocks the workspace.
      try {
        const attemptsQuery = new URLSearchParams({ tenantId });
        const attemptsResult = await apiCall<{ data: GenerationAttemptRef[] }>(
          'GET',
          `/studio/content-items/${script.contentItemId}/generation-attempts?${attemptsQuery.toString()}`,
          { cookieHeader: cookieHdr },
        );
        generationAttempts = attemptsResult.body.data;
      } catch {
        generationAttempts = undefined;
      }
    } catch {
      scriptError = translate('studioScripts.scriptLoadError');
    }
  }

  return (
    <div>
      <Card variant="object" title={translate('studioScripts.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={tenantId} />
          <button type="submit" className="vyra-button vyra-button-secondary">
            {translate('contentTracking.applyFilter')}
          </button>
        </form>

        {loadError && (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        )}

        {!tenantId ? (
          <p className="vyra-type-body-md">{translate('studioRequests.selectTenant')}</p>
        ) : items.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioScripts.empty')}</p>
        ) : (
          <ul className="vyra-content-list">
            {items.map((item) => (
              <li key={item.id} className="vyra-content-row">
                <StatusChip vocabulary="contentItem" state={item.state} />
                <a
                  className="vyra-type-body-sm"
                  href={`?${new URLSearchParams({ tenantId, scriptItemId: item.id }).toString()}`}
                >
                  {translate('studioScripts.viewScript')}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {(script || scriptError) && (
        <Card variant="panel" title={translate('studioScripts.viewScript')}>
          {scriptError ? (
            <Banner scope="region" tone="error" message={scriptError} />
          ) : (
            script && (
              <ScriptWorkspace
                tenantId={tenantId!}
                contentItemId={script.contentItemId}
                initialBody={script.body}
                initialWordCount={script.wordCount}
                initialEstimatedDurationSeconds={script.estimatedDurationSeconds}
                wordsPerMinute={script.wordsPerMinute}
                maxScriptRevisions={script.maxScriptRevisions}
                revisions={script.revisions}
                versionNumber={script.versionNumber}
                contentItemState={selectedItemState ?? CONTENT_ITEM_STATE.scriptReview}
                provenance={script.provenance}
                readOnly={workspaceReadOnly}
                lockedBy={script.scriptLockedBy}
                generationAttempts={generationAttempts}
              />
            )
          )}
        </Card>
      )}
    </div>
  );
}
