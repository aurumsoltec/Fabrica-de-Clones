/**
 * Machine-readable registry of ingestion entry points (P9.07, FF-26) — not a
 * comment, so the FF-26 static check reads one source of truth instead of a
 * hand-maintained list that goes stale (mirrors `webhooks.manifest.ts`'s role
 * for FF-24).
 *
 * Every entry names the file that must call `validateUpload` before it calls
 * into the parser dispatch (`parsing/index.ts`'s `parseByKind`). A future
 * second upload path (a different origin, a different worker) is registered
 * here, which is what lets FF-26 check it too rather than only the first
 * path ever written.
 */
export interface UploadRouteEntry {
  name: string;
  handlerFile: string;
}

export const UPLOAD_ROUTES: readonly UploadRouteEntry[] = [
  { name: 'knowledge-ingest-pipeline', handlerFile: 'pipeline.ts' },
];
