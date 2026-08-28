import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  CommandPalette, buildPaletteCorpus, usePaletteShortcut,
  PORTAL_IA, STUDIO_IA, CONTROL_IA, type RouteManifestEntry, type PaletteAction,
} from '../src/index';

/** P20.03 — command palette with an authorized action corpus. */

describe('AC-1 — Cmd/Ctrl+K opens the palette, suppressed in a text field', () => {
  it('opens on Ctrl+K from anywhere', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    function Harness() {
      usePaletteShortcut(onOpen);
      return <div>x</div>;
    }
    render(<Harness />);
    await user.keyboard('{Control>}k{/Control}');
    expect(onOpen).toHaveBeenCalled();
  });

  it('EX-P20-11 — does not open while focus is inside a text field', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    function Harness() {
      usePaletteShortcut(onOpen);
      return <input aria-label="campo" />;
    }
    render(<Harness />);
    screen.getByLabelText('campo').focus();
    await user.keyboard('{Control>}k{/Control}');
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('AC-2 — four scopes, grouped, with keyboard navigation', () => {
  const manifest: RouteManifestEntry[] = [{ id: 'studio-overview', path: '/overview', surface: 'studio', label: 'Operações', l1: 'Operations' }];

  it('renders the Go to group for every surface', () => {
    render(
      <CommandPalette open surface="studio" onClose={() => {}} manifest={manifest}
        onNavigate={() => {}} query="" onQueryChange={() => {}} />,
    );
    expect(screen.getByRole('group', { name: 'Ir para' })).toBeTruthy();
  });

  it('renders Find client only for Studio/Control, never Portal', () => {
    const clientResults = [{ id: 'c1', label: 'Cliente A', onSelect: () => {} }];
    const { rerender } = render(
      <CommandPalette open surface="studio" onClose={() => {}} manifest={manifest}
        onNavigate={() => {}} query="" onQueryChange={() => {}} clientResults={clientResults} />,
    );
    expect(screen.getByRole('group', { name: 'Buscar cliente' })).toBeTruthy();

    rerender(
      <CommandPalette open surface="portal" onClose={() => {}} manifest={manifest}
        onNavigate={() => {}} query="" onQueryChange={() => {}} clientResults={clientResults} />,
    );
    expect(screen.queryByRole('group', { name: 'Buscar cliente' })).toBeNull();
  });
});

describe('AC-3 — the corpus is derived from the manifest; no excess action', () => {
  it('EX-P20-02 — an action whose target is absent from the manifest never reaches the corpus', () => {
    const manifest: RouteManifestEntry[] = [{ id: 'studio-overview', path: '/overview', surface: 'studio', label: 'Operações', l1: 'Operations' }];
    const actions: PaletteAction[] = [
      { id: 'a1', label: 'Aprovar', targetEntryId: 'studio-overview', onSelect: () => {} },
      { id: 'a2', label: 'Ação não autorizada', targetEntryId: 'control-audit', onSelect: () => {} },
    ];
    const groups = buildPaletteCorpus({ surface: 'studio', manifest, onNavigate: () => {}, actions });
    const actionGroup = groups.find((g) => g.scope === 'action');
    expect(actionGroup?.results.map((r) => r.id)).toEqual(['a1']);
  });

  it('a matrix test: for every declared surface manifest, the go-to corpus is exactly the manifest ids, zero excess', () => {
    for (const [surface, ia] of [['portal', PORTAL_IA], ['studio', STUDIO_IA], ['control', CONTROL_IA]] as const) {
      const groups = buildPaletteCorpus({ surface, manifest: ia, onNavigate: () => {} });
      const goTo = groups.find((g) => g.scope === 'go-to')!;
      expect(goTo.results.map((r) => r.id).sort()).toEqual(ia.map((e) => e.id).sort());
    }
  });
});

describe('AC-4 — Portal ships the reduced corpus', () => {
  it('Portal has no find-client and no action scope even when supplied', () => {
    const manifest: RouteManifestEntry[] = [{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }];
    const groups = buildPaletteCorpus({
      surface: 'portal', manifest, onNavigate: () => {},
      clientResults: [{ id: 'c1', label: 'X', onSelect: () => {} }],
      actions: [{ id: 'a1', label: 'X', targetEntryId: 'portal-dashboard', onSelect: () => {} }],
    });
    expect(groups.map((g) => g.scope)).toEqual(['go-to']);
  });

  it('Portal keeps find-content when results are supplied', () => {
    const manifest: RouteManifestEntry[] = [{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }];
    const groups = buildPaletteCorpus({
      surface: 'portal', manifest, onNavigate: () => {},
      contentResults: [{ id: 'ci1', label: 'Item de conteúdo', onSelect: () => {} }],
    });
    expect(groups.map((g) => g.scope)).toEqual(['go-to', 'find-content']);
  });
});

describe('AC-5 — search announces its result count and renders the filtered empty state', () => {
  const manifest: RouteManifestEntry[] = [{ id: 'studio-overview', path: '/overview', surface: 'studio', label: 'Operações', l1: 'Operations' }];

  it('announces a live result count', () => {
    render(
      <CommandPalette open surface="studio" onClose={() => {}} manifest={manifest}
        onNavigate={() => {}} query="" onQueryChange={() => {}} />,
    );
    expect(screen.getByText('1 resultados')).toBeTruthy();
  });

  it('renders the filtered empty state when nothing matches', () => {
    render(
      <CommandPalette open surface="studio" onClose={() => {}} manifest={manifest}
        onNavigate={() => {}} query="zzz-no-match" onQueryChange={() => {}} />,
    );
    expect(screen.getByText('Nada encontrado')).toBeTruthy();
  });

  it('typing filters the go-to results', async () => {
    const user = userEvent.setup();
    const twoEntries: RouteManifestEntry[] = [
      { id: 'a', path: '/a', surface: 'studio', label: 'Alpha', l1: 'X' },
      { id: 'b', path: '/b', surface: 'studio', label: 'Beta', l1: 'X' },
    ];
    function Harness() {
      const [query, setQuery] = useState('');
      return (
        <CommandPalette open surface="studio" onClose={() => {}} manifest={twoEntries}
          onNavigate={() => {}} query={query} onQueryChange={setQuery} />
      );
    }
    render(<Harness />);
    await user.type(screen.getByRole('textbox', { name: 'Paleta de comandos' }), 'Alpha');
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Beta' })).toBeNull();
  });
});
