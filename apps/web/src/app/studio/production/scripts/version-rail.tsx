'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import { Overlay, translate, type StringKey } from '@vyra/ui';
import { diffChanges, wordDiff, type WordDiffToken } from '../../../../lib/word-diff';

/**
 * P22.03 — the version rail and diff (§25.4). `revisions` is the same array
 * `GET .../script` already returns (`scriptDetailSchema.revisions`, ADR-0037
 * added `body` to it) — no separate endpoint.
 *
 * Disclosed gaps (no backing data, stated rather than fabricated): `script`
 * has no `author` column (T04/T07 are system-triggered; there is no
 * per-version human author to show), and no join exists from a
 * `generation_attempt` back to the script version it was produced from, so
 * AC-5's "which version the current audio/video derive from" is not shown.
 */

export interface ScriptRevisionSummary {
  id: string;
  versionNumber: number;
  status: 'current' | 'superseded' | 'rejected';
  wordCount: number;
  createdAt: string;
  body: string;
  /** P22.03 AC-1 — non-null only when `status === 'rejected'`. */
  rejectionReason: string | null;
}

export interface VersionRailProps {
  revisions: readonly ScriptRevisionSummary[];
  maxScriptRevisions: number;
}

const STATUS_LABEL_KEY: Record<ScriptRevisionSummary['status'], StringKey> = {
  current: 'versionRail.statusCurrent',
  superseded: 'versionRail.statusSuperseded',
  rejected: 'versionRail.statusRejected',
};

function DiffPane({ tokens, side }: { tokens: readonly WordDiffToken[]; side: 'from' | 'to' }) {
  const kindToShow: WordDiffToken['kind'] = side === 'from' ? 'delete' : 'insert';
  return (
    <p className="vyra-type-body-md vyra-diff-pane" data-diff-side={side}>
      {tokens
        .filter((t) => t.kind === 'equal' || t.kind === kindToShow)
        .map((t, i) => (
          <span key={i} data-diff={t.kind === 'equal' ? undefined : t.kind}>
            {t.text}
          </span>
        ))}
    </p>
  );
}

function VersionDiff({ from, to, onClose }: { from: ScriptRevisionSummary; to: ScriptRevisionSummary; onClose: () => void }) {
  const tokens = useMemo(() => wordDiff(from.body, to.body), [from.body, to.body]);
  const changes = useMemo(() => diffChanges(tokens), [tokens]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');

  function move(delta: number) {
    if (changes.length === 0) return;
    const next = Math.max(0, Math.min(changes.length - 1, activeIndex + delta));
    setActiveIndex(next);
    const change = changes[next]!;
    setAnnouncement(
      translate(change.kind === 'insert' ? 'versionRail.diffInsertAnnounce' : 'versionRail.diffDeleteAnnounce', undefined, {
        text: change.text.trim(),
        index: next + 1,
        count: changes.length,
      }),
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'n') { event.preventDefault(); move(1); }
    if (event.key === 'p') { event.preventDefault(); move(-1); }
  }

  return (
    <Overlay kind="drawer" open onClose={onClose} title={translate('versionRail.diffTitle', undefined, { from: from.versionNumber, to: to.versionNumber })} size="lg">
      <div className="vyra-version-diff" tabIndex={0} onKeyDown={onKeyDown} role="group" aria-label={translate('versionRail.diffTitle', undefined, { from: from.versionNumber, to: to.versionNumber })}>
        <p className="vyra-type-body-sm">{translate('versionRail.diffKeyboardHint')}</p>
        <div className="vyra-version-diff-columns">
          <DiffPane tokens={tokens} side="from" />
          <DiffPane tokens={tokens} side="to" />
        </div>
        <div aria-live="polite" className="vyra-type-body-sm" data-visually-hidden="true">{announcement}</div>
      </div>
    </Overlay>
  );
}

export function VersionRail({ revisions, maxScriptRevisions }: VersionRailProps) {
  const ordered = useMemo(() => [...revisions].sort((a, b) => b.versionNumber - a.versionNumber), [revisions]);
  const usedRevisions = Math.max(0, revisions.length - 1);
  const atLastPermitted = usedRevisions === maxScriptRevisions - 1;
  const [compareFrom, setCompareFrom] = useState<string | null>(null);
  const [compareTo, setCompareTo] = useState<string | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);

  const fromVersion = ordered.find((v) => v.id === compareFrom) ?? null;
  const toVersion = ordered.find((v) => v.id === compareTo) ?? null;

  return (
    <section aria-label={translate('versionRail.title')}>
      <h3 className="vyra-type-label-md">{translate('versionRail.title')}</h3>
      <p className="vyra-type-body-sm">
        {translate('versionRail.budgetLabel', undefined, { used: usedRevisions, max: maxScriptRevisions })}
      </p>
      {atLastPermitted && (
        <p className="vyra-type-body-sm vyra-tone-warning">{translate('versionRail.lastRevisionWarning')}</p>
      )}

      <ul className="vyra-version-rail-list">
        {ordered.map((v) => (
          <li key={v.id} className="vyra-version-rail-item" data-current={v.status === 'current' || undefined}>
            <span className="vyra-type-body-sm">
              {translate('versionRail.versionLabel', undefined, { version: v.versionNumber })} — {translate(STATUS_LABEL_KEY[v.status])}
            </span>
            {v.status === 'rejected' && v.rejectionReason && (
              <p className="vyra-type-body-sm vyra-tone-warning">{v.rejectionReason}</p>
            )}
            <label className="vyra-type-body-sm">
              <input type="radio" name="compare-from" checked={compareFrom === v.id} onChange={() => setCompareFrom(v.id)} />
              {translate('versionRail.selectFrom')}
            </label>
            <label className="vyra-type-body-sm">
              <input type="radio" name="compare-to" checked={compareTo === v.id} onChange={() => setCompareTo(v.id)} />
              {translate('versionRail.selectTo')}
            </label>
          </li>
        ))}
      </ul>

      <button
        type="button"
        className="vyra-button vyra-button-secondary"
        disabled={!fromVersion || !toVersion || fromVersion.id === toVersion.id}
        onClick={() => setDiffOpen(true)}
      >
        {translate('versionRail.compare')}
      </button>

      {diffOpen && fromVersion && toVersion && (
        <VersionDiff from={fromVersion} to={toVersion} onClose={() => setDiffOpen(false)} />
      )}
    </section>
  );
}
