'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Overlay } from '../overlays/overlay';
import { EmptyState } from '../states/states';
import { translate } from '../i18n/strings';
import type { RouteManifestEntry, Surface } from './route-manifest';

/**
 * The command palette — §3.3 (P20.03).
 *
 * AC-3's defence: `Action` entries are never free-standing — every one
 * references a `targetEntryId` and is dropped unless that id is present in
 * `manifest`, the same manifest `NavRail` renders from. An action the caller
 * supplies for a route the session cannot enter (absent from `manifest`)
 * simply never reaches the corpus; there is no separate authorization
 * decision made here (NG1).
 */

export const PALETTE_SCOPES = ['go-to', 'find-content', 'find-client', 'action'] as const;
export type PaletteScope = (typeof PALETTE_SCOPES)[number];

export interface PaletteResult {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly onSelect: () => void;
}

export interface PaletteAction {
  readonly id: string;
  readonly label: string;
  /** Must name an entry present in `manifest` — see AC-3. */
  readonly targetEntryId: string;
  readonly onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  surface: Surface;
  manifest: readonly RouteManifestEntry[];
  onNavigate: (entry: RouteManifestEntry) => void;
  contentResults?: readonly PaletteResult[];
  clientResults?: readonly PaletteResult[];
  actions?: readonly PaletteAction[];
  query: string;
  onQueryChange: (query: string) => void;
  searching?: boolean;
  recentSelectionIds?: readonly string[];
}

/** AC-4 — Portal ships the reduced corpus: navigation plus the tenant's own content (no client search, no actions). */
function corpusForSurface(surface: Surface): readonly PaletteScope[] {
  return surface === 'portal' ? ['go-to', 'find-content'] : PALETTE_SCOPES;
}

interface CorpusGroup {
  scope: PaletteScope;
  label: string;
  results: Array<{ id: string; label: string; description?: string; onSelect: () => void }>;
}

export function buildPaletteCorpus({
  surface, manifest, onNavigate, contentResults = [], clientResults = [], actions = [],
}: Pick<CommandPaletteProps, 'surface' | 'manifest' | 'onNavigate' | 'contentResults' | 'clientResults' | 'actions'>): CorpusGroup[] {
  const allowedScopes = new Set(corpusForSurface(surface));
  const manifestIds = new Set(manifest.map((e) => e.id));
  const groups: CorpusGroup[] = [];

  if (allowedScopes.has('go-to')) {
    groups.push({
      scope: 'go-to', label: translate('palette.scopeGoTo'),
      results: manifest.map((entry) => ({ id: entry.id, label: entry.label, onSelect: () => onNavigate(entry) })),
    });
  }
  if (allowedScopes.has('find-content') && contentResults.length > 0) {
    groups.push({ scope: 'find-content', label: translate('palette.scopeFindContent'), results: [...contentResults] });
  }
  if (allowedScopes.has('find-client') && clientResults.length > 0) {
    groups.push({ scope: 'find-client', label: translate('palette.scopeFindClient'), results: [...clientResults] });
  }
  if (allowedScopes.has('action')) {
    // AC-3 — dropped, not disabled, when the target is not in the manifest.
    const authorized = actions.filter((action) => manifestIds.has(action.targetEntryId));
    if (authorized.length > 0) {
      groups.push({
        scope: 'action', label: translate('palette.scopeAction'),
        results: authorized.map((a) => ({ id: a.id, label: a.label, onSelect: a.onSelect })),
      });
    }
  }
  return groups;
}

const isTextFieldFocused = (): boolean => {
  const el = document.activeElement;
  return el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || (el as HTMLElement | null)?.isContentEditable === true;
};

/** AC-1 — the global ⌘K/Ctrl+K listener; suppressed inside a text field (EX-P20-11). */
export function usePaletteShortcut(onOpen: () => void) {
  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (isTextFieldFocused()) return;
        event.preventDefault();
        onOpen();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onOpen]);
}

export function CommandPalette({
  open, onClose, surface, manifest, onNavigate, contentResults, clientResults, actions,
  query, onQueryChange, searching = false, recentSelectionIds = [],
}: CommandPaletteProps) {
  const groups = useMemo(
    () => buildPaletteCorpus({ surface, manifest, onNavigate, contentResults, clientResults, actions }),
    [surface, manifest, onNavigate, contentResults, clientResults, actions],
  );
  const filtered = query.trim()
    ? groups
      .map((g) => ({ ...g, results: g.results.filter((r) => r.label.toLowerCase().includes(query.trim().toLowerCase())) }))
      .filter((g) => g.results.length > 0)
    : groups;
  const totalResults = filtered.reduce((n, g) => n + g.results.length, 0);
  const flatResults = filtered.flatMap((g) => g.results);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setActiveIndex(0); }, [query, open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex((i) => Math.min(flatResults.length - 1, i + 1)); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex((i) => Math.max(0, i - 1)); }
    if (event.key === 'Enter') { event.preventDefault(); flatResults[activeIndex]?.onSelect(); }
  };

  return (
    <Overlay kind="dialog" open={open} onClose={onClose} title={translate('palette.title')} singleFieldForm size="lg">
      <div onKeyDown={onKeyDown}>
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder={translate('palette.placeholder')}
          onChange={(event) => onQueryChange(event.target.value)}
          aria-label={translate('palette.title')}
          className="vyra-palette-input"
        />
        <p aria-live="polite" className="vyra-palette-result-count vyra-type-body-sm" data-visually-hidden="true">
          {searching ? '' : translate('palette.resultCount', undefined, { count: totalResults })}
        </p>
        {totalResults === 0 ? (
          <EmptyState kind="filtered" title={translate('palette.noResultsTitle')} body={translate('palette.noResultsBody')}
            onClearFilters={() => onQueryChange('')} />
        ) : (
          filtered.map((group) => (
            <div key={group.scope} role="group" aria-label={group.label}>
              <p className="vyra-type-label-sm">{group.label}</p>
              <ul>
                {group.results.map((result) => {
                  const index = flatResults.indexOf(result);
                  return (
                    <li key={result.id}>
                      <button
                        type="button"
                        data-active={index === activeIndex || undefined}
                        data-recent={recentSelectionIds.includes(result.id) || undefined}
                        onClick={result.onSelect}
                      >
                        {result.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>
    </Overlay>
  );
}
