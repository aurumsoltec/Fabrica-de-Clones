'use client';

import { useId, useRef, type ChangeEvent } from 'react';
import { StatusChip } from '../status/status-chip';
import { DeterminateProgress } from '../states/states';
import { translate } from '../i18n/strings';
import { TOUCH_TARGET_COARSE_MIN_PX } from '../tokens/scales';

/**
 * The upload primitive — §24.7, §21.4 (P19.06 AC-3, AC-4, AC-5).
 *
 * Validation happens before a single byte transfers, and the five knowledge
 * states (`uploaded`, `processing`, `indexed`, `partial`, `failed`) render
 * through `StatusChip`'s `knowledge` vocabulary (P18.13) — the same table
 * the rest of the product uses, so ingestion state means the same thing
 * everywhere.
 */

export function prefersCoarsePointer(): boolean {
  if (typeof globalThis.matchMedia !== 'function') return false;
  return globalThis.matchMedia('(pointer: coarse)').matches;
}

export interface UploadConstraints {
  /** MIME types, e.g. `application/pdf`, or extensions like `.docx`. */
  readonly acceptedTypes: readonly string[];
  readonly maxSizeBytes: number;
}

export interface RejectedFile {
  readonly name: string;
  readonly reason: string;
}

function matchesAcceptedType(file: File, acceptedTypes: readonly string[]): boolean {
  return acceptedTypes.some((pattern) => {
    if (pattern.startsWith('.')) return file.name.toLowerCase().endsWith(pattern.toLowerCase());
    if (pattern.endsWith('/*')) return file.type.startsWith(pattern.slice(0, -1));
    return file.type === pattern;
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/** AC-3 — validated before any byte transfers. Pure, so it is testable without a network. */
export function validateFile(file: File, constraints: UploadConstraints): RejectedFile | null {
  if (!matchesAcceptedType(file, constraints.acceptedTypes)) {
    return { name: file.name, reason: translate('upload.rejectedTypeReason') };
  }
  if (file.size > constraints.maxSizeBytes) {
    return { name: file.name, reason: translate('upload.rejectedSizeReason', undefined, { max: formatBytes(constraints.maxSizeBytes) }) };
  }
  return null;
}

export function validateFiles(
  files: readonly File[], constraints: UploadConstraints,
): { accepted: File[]; rejected: RejectedFile[] } {
  const accepted: File[] = [];
  const rejected: RejectedFile[] = [];
  for (const file of files) {
    const problem = validateFile(file, constraints);
    if (problem) rejected.push(problem); else accepted.push(file);
  }
  return { accepted, rejected };
}

export type UploadStatus = 'uploaded' | 'processing' | 'indexed' | 'partial' | 'failed';

export interface UploadItem {
  readonly id: string;
  readonly name: string;
  readonly sizeBytes: number;
  /** Present while the transfer itself is in flight; absent once a status applies. */
  readonly progressPercent?: number;
  readonly status?: UploadStatus;
}

export interface UploadPrimitiveProps {
  label: string;
  constraints: UploadConstraints;
  items: readonly UploadItem[];
  onFilesSelected: (accepted: readonly File[]) => void;
  onRejected?: (rejected: readonly RejectedFile[]) => void;
  onCancel: (id: string) => void;
}

export function UploadPrimitive({ label, constraints, items, onFilesSelected, onRejected, onCancel }: UploadPrimitiveProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const coarse = prefersCoarsePointer();

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    const { accepted, rejected } = validateFiles(files, constraints);
    if (accepted.length > 0) onFilesSelected(accepted);
    if (rejected.length > 0) onRejected?.(rejected);
    // Never blocks the page: the input resets immediately, the caller drives
    // transfer state asynchronously through `items`.
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="vyra-upload" data-coarse-pointer={coarse}>
      <label htmlFor={inputId} className="vyra-button vyra-button-secondary" data-min-touch={TOUCH_TARGET_COARSE_MIN_PX}>
        {label}
        <input
          ref={inputRef} id={inputId} type="file" multiple
          accept={constraints.acceptedTypes.join(',')}
          // AC-5 — on coarse pointers the picker also offers camera/document sources.
          capture={coarse ? 'environment' : undefined}
          onChange={handleChange}
          style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}
        />
      </label>

      <ul className="vyra-upload-list">
        {items.map((item) => (
          <li key={item.id} className="vyra-upload-item">
            <span className="vyra-type-body-sm">{item.name}</span>
            <span className="vyra-type-mono-sm">{formatBytes(item.sizeBytes)}</span>
            {item.status ? (
              <StatusChip vocabulary="knowledge" state={item.status} />
            ) : (
              <>
                <DeterminateProgress
                  label={translate('upload.progress', undefined, { percent: item.progressPercent ?? 0 })}
                  value={item.progressPercent ?? 0}
                />
                <button
                  type="button" onClick={() => onCancel(item.id)}
                  aria-label={translate('upload.cancel')}
                  data-min-touch={TOUCH_TARGET_COARSE_MIN_PX}
                >
                  ×
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
