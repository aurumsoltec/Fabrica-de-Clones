import { presentError } from '@vyra/ui';

/**
 * Renders an `apps/api` RFC 9457 stable `code` through `@vyra/ui`'s §13.3
 * message map (api-contracts.md §2 — the UI shows the stable code's VYRA
 * sentence, never the server's `detail` prose). Shared by every P15 screen
 * that surfaces a mutation error, so the `Parameters<typeof presentError>`
 * workaround (`@vyra/ui` does not re-export `ErrorCode` — apps/web cannot
 * import `@vyra/contracts`, ADR-0003) lives in exactly one place.
 */
export function errorPresentation(code: string | null | undefined) {
  if (!code) return null;
  return presentError(code as Parameters<typeof presentError>[0]) ?? presentError('internal_error');
}
