'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, UploadPrimitive, translate, type UploadItem } from '@vyra/ui';
import type { KnowledgeSourceKind } from '@vyra/contracts';
import { studioKnowledgeUploadUrlAction, studioRegisterKnowledgeSourceAction } from '../../../actions/studio-actions';

const ACCEPTED_TYPES = [
  'application/pdf', '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx',
  'text/plain', '.txt',
  'audio/mpeg', 'audio/wav', '.mp3', '.wav',
] as const;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** ASM-P9-01's closed set has no "infer from MIME" rule of its own; this is a plain, disclosed default, not a parsing decision (P9's real pipeline still does all content inspection). */
function inferKind(contentType: string): KnowledgeSourceKind {
  if (contentType === 'application/pdf') return 'pdf';
  if (contentType.includes('presentation')) return 'presentation';
  if (contentType.startsWith('audio/')) return 'audio';
  if (contentType === 'text/plain') return 'text';
  return 'document';
}

/**
 * P22.04 AC-3 — Studio-side upload, over the exact same presigned-URL +
 * register contract P9/P15 already established (`uploadUrlRequestSchema`/
 * `registerKnowledgeSourceRequestSchema`, extended here only with the
 * explicit `tenantId` §4 convention already used by every other Studio
 * route). No parsing in the browser: this component only `PUT`s raw bytes to
 * the presigned target and registers the resulting object; P9's own
 * ingestion pipeline does the rest, exactly as it does for a Portal upload.
 */
export function KnowledgeUpload({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const xhrs = useRef(new Map<string, XMLHttpRequest>());

  async function uploadOne(file: File) {
    const id = crypto.randomUUID();
    setItems((prev) => [...prev, { id, name: file.name, sizeBytes: file.size, progressPercent: 0 }]);

    const { data: target, error: urlError } = await studioKnowledgeUploadUrlAction(tenantId, file.type, file.size);
    if (urlError || !target) {
      setError(urlError);
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, progressPercent: undefined, status: 'failed' } : i)));
      return;
    }

    const putOk = await new Promise<boolean>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhrs.current.set(id, xhr);
      xhr.open('PUT', target.url);
      for (const [key, value] of Object.entries(target.requiredHeaders)) xhr.setRequestHeader(key, value);
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, progressPercent: Math.round((event.loaded / event.total) * 100) } : i)));
      };
      xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
      xhr.onerror = () => resolve(false);
      xhr.onabort = () => resolve(false);
      xhr.send(file);
    });
    xhrs.current.delete(id);

    if (!putOk) {
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, progressPercent: undefined, status: 'failed' } : i)));
      return;
    }

    const registerResult = await studioRegisterKnowledgeSourceAction(
      tenantId, inferKind(file.type), 'upload', file.type, file.size, target.sourceRef,
    );
    if (registerResult.error) {
      setError(registerResult.error);
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, progressPercent: undefined, status: 'failed' } : i)));
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, progressPercent: undefined, status: 'uploaded' } : i)));
    router.refresh();
  }

  return (
    <div className="vyra-knowledge-upload">
      {error && <Banner scope="region" tone="error" message={error} onDismiss={() => setError(null)} />}
      <UploadPrimitive
        label={translate('studioKnowledge.uploadAction')}
        constraints={{ acceptedTypes: ACCEPTED_TYPES, maxSizeBytes: MAX_UPLOAD_BYTES }}
        items={items}
        onFilesSelected={(files) => { for (const file of files) void uploadOne(file); }}
        onRejected={(rejected) => setError(rejected.map((r) => `${r.name}: ${r.reason}`).join('; '))}
        onCancel={(id) => {
          xhrs.current.get(id)?.abort();
          setItems((prev) => prev.filter((i) => i.id !== id));
        }}
      />
    </div>
  );
}
