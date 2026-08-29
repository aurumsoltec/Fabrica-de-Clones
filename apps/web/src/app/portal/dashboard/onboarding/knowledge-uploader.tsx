'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, UploadPrimitive, translate, type UploadItem, type RejectedFile, type UploadStatus } from '@vyra/ui';
import {
  getKnowledgeUploadUrlAction,
  registerKnowledgeSourceAction,
  deleteKnowledgeSourceAction,
} from '../../../actions/onboarding-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import type { OnboardingKnowledgeSource } from '../../../../lib/onboarding';

/**
 * P21.02 step 5 (`KnowledgeUploader`, §31.2). Direct-to-S3 upload
 * (`api-contracts.md` §3.6): this component gets a presigned target from a
 * server action, `PUT`s the file straight to it from the browser, then
 * registers the object — the file's bytes never pass through the Next.js
 * server.
 *
 * `existing`'s real status vocabulary (`received|parsing|chunking|
 * embedding|ready|failed|superseded`, `knowledge/primitives.ts`) does not
 * match `@vyra/ui`'s `knowledge` `StatusChip` table (`uploaded|processing|
 * indexed|partial|failed`, built before the real backend's status set was
 * finalised — a P18/P9 drift this component works around rather than
 * silently mis-binds) — `toDisplayStatus` below maps the real value onto the
 * closest existing chip state so nothing throws `UnknownStatusError`.
 */

/**
 * `knowledgeSourceViewSchema` (`packages/contracts`) carries no filename —
 * knowledge sources are not identified by name anywhere in the real
 * contract. `displayName` below derives a stable, honest label from `kind` +
 * `createdAt` rather than inventing one.
 */
function displayName(source: OnboardingKnowledgeSource): string {
  return translate('onboarding.knowledgeItemLabel', undefined, {
    kind: source.kind,
    date: new Date(source.createdAt).toLocaleDateString('pt-BR', { dateStyle: 'medium' }),
  });
}

function toDisplayStatus(realStatus: string): UploadStatus {
  if (realStatus === 'ready') return 'indexed';
  if (realStatus === 'failed') return 'failed';
  if (realStatus === 'received') return 'uploaded';
  if (realStatus === 'superseded') return 'partial';
  // parsing | chunking | embedding
  return 'processing';
}

function inferKind(contentType: string): string {
  if (contentType.includes('pdf')) return 'pdf';
  if (contentType.startsWith('audio/')) return 'audio';
  if (contentType.includes('presentation')) return 'presentation';
  return 'document';
}

const CONSTRAINTS = {
  acceptedTypes: ['.pdf', '.doc', '.docx', '.txt', '.md', 'application/pdf', 'text/plain'],
  maxSizeBytes: 25 * 1024 * 1024,
};

export function KnowledgeUploader({ existing }: { existing: readonly OnboardingKnowledgeSource[] }) {
  const router = useRouter();
  const [inFlight, setInFlight] = useState<Record<string, { name: string; sizeBytes: number; progressPercent: number }>>({});
  const [error, setError] = useState<string | null>(null);
  const cancelledRef = useRef<Set<string>>(new Set());

  const uploadOne = useCallback(
    async (file: File) => {
      const localId = crypto.randomUUID();
      setInFlight((prev) => ({ ...prev, [localId]: { name: file.name, sizeBytes: file.size, progressPercent: 0 } }));

      try {
        const target = await getKnowledgeUploadUrlAction(file.type || 'application/octet-stream', file.size);
        if (cancelledRef.current.has(localId)) return;

        const putResponse = await fetch(target.url, {
          method: 'PUT',
          headers: { 'content-type': file.type || 'application/octet-stream', ...target.requiredHeaders },
          body: file,
        });
        if (!putResponse.ok) throw new Error('upload_transport_failed');
        if (cancelledRef.current.has(localId)) return;

        const result = await registerKnowledgeSourceAction({
          kind: inferKind(file.type),
          declaredContentType: file.type || 'application/octet-stream',
          declaredByteSize: file.size,
          sourceRef: target.sourceRef,
        });
        if (result.error) throw new Error(result.error);

        router.refresh();
      } catch (err) {
        setError(err instanceof Error && err.message !== 'upload_transport_failed' ? err.message : 'provider_unavailable');
      } finally {
        setInFlight((prev) => {
          const next = { ...prev };
          delete next[localId];
          return next;
        });
      }
    },
    [router],
  );

  const handleFilesSelected = useCallback(
    (accepted: readonly File[]) => {
      for (const file of accepted) void uploadOne(file);
    },
    [uploadOne],
  );

  const handleRejected = useCallback((rejected: readonly RejectedFile[]) => {
    if (rejected[0]) setError(rejected[0].reason);
  }, []);

  const handleCancel = useCallback((id: string) => {
    cancelledRef.current.add(id);
    setInFlight((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const items: UploadItem[] = [
    ...Object.entries(inFlight).map(([id, v]) => ({ id, name: v.name, sizeBytes: v.sizeBytes, progressPercent: v.progressPercent })),
    ...existing.map((s) => ({ id: s.id, name: displayName(s), sizeBytes: s.declaredByteSize, status: toDisplayStatus(s.status) })),
  ];

  const errorPresentationValue = errorPresentation(error);

  return (
    <div className="vyra-onboarding-knowledge-uploader">
      {errorPresentationValue && (
        <Banner scope="region" tone="error" message={`${errorPresentationValue.message} ${errorPresentationValue.nextAction}`} onDismiss={() => setError(null)} />
      )}
      <UploadPrimitive
        label={translate('onboarding.knowledgeUploadLabel')}
        constraints={CONSTRAINTS}
        items={items}
        onFilesSelected={handleFilesSelected}
        onRejected={handleRejected}
        onCancel={handleCancel}
      />
      {existing.length > 0 && (
        <ul className="vyra-onboarding-knowledge-list">
          {existing.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="vyra-button vyra-button-ghost"
                onClick={() => {
                  void deleteKnowledgeSourceAction(s.id).then(() => router.refresh());
                }}
              >
                {translate('onboarding.knowledgeRemove', undefined, { name: displayName(s) })}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
