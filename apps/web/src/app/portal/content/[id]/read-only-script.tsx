import { Card, translate } from '@vyra/ui';
import { apiCall } from '../../../../lib/api';

interface ScriptDetail {
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
}

/** §31.6 Script tab — read-only once the item is past `SCRIPT_REVIEW` (the approval screen owns that state's own read). */
export async function ReadOnlyScript({ itemId, cookieHeader }: { itemId: string; cookieHeader: string }) {
  let script: ScriptDetail | null = null;
  try {
    const result = await apiCall<ScriptDetail>('GET', `/content-items/${itemId}/script`, { cookieHeader });
    script = result.body;
  } catch {
    script = null;
  }

  if (!script) return null;

  return (
    <Card variant="panel" title={translate('scriptApproval.title')}>
      <p className="vyra-type-body-sm">
        {translate('scriptApproval.versionLabel', undefined, {
          version: script.versionNumber,
          wordCount: script.wordCount,
          duration: script.estimatedDurationSeconds,
        })}
      </p>
      <p className="vyra-type-body-md vyra-script-body">{script.body}</p>
    </Card>
  );
}
