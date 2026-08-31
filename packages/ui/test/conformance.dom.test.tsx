import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Check } from 'lucide-react';
import * as ui from '../src/index';
// ADR-0035/P24.06 — the five heavy families live behind their own entry
// points, not the light barrel; this harness still asserts every one of
// them (AC-1's coverage check below reads all six modules, not just `ui`).
import * as heavyCharts from '../src/charts/index';
import * as heavyGrid from '../src/grid/index';
import * as heavyEditor from '../src/editor/index';
import * as heavyPlayer from '../src/media/player';
import * as heavyDrag from '../src/interaction/index';
import * as heavyCalendar from '../src/calendar/calendar';
import {
  LineChart, MultiLineChart, AreaChart, BarChart, StackedBarChart, Meter, Sparkline, CalendarHeatGrid,
} from '../src/charts/index';
import { DataGrid } from '../src/grid/index';
import { MediaPlayer, MediaComparisonPlayer, WaveformPlayer } from '../src/media/player';
import { ScriptEditor } from '../src/editor/index';
import { DragIntentProvider, Draggable, DropTarget } from '../src/interaction/index';
import { MonthGrid, WeekColumns, AgendaList, CalendarChip, CalendarTimezoneHeader } from '../src/calendar/calendar';
import {
  Button, Card, Checkbox, Combobox, DeterminateProgress, EmptyState, ErrorState,
  Icon, InlineSpinner, LiveIndicator, LiveRegion, MOTION_PATTERNS, MOTION_SPECS,
  Overlay, OverlayProvider, RadioGroup, Section, SegmentedControl, Select,
  LiveStateChip, Skeleton, Slider, StatusChip, Switch, Table, TextArea, TextInput, Timestamp,
  checkContrast, CursorPagination, DestructiveConfirm, Banner,
  UploadPrimitive,
  AppShell, NavRail, ObjectTabs, Breadcrumbs, RailCollapseToggle, ShellDataRegion,
  CommandPalette, NotificationBell, NotificationPanel,
  AccountMenu, SessionExpiryBanner, SessionRevokedNotice,
  AdaptiveRail, OffCanvasRail, BottomTabBar, DesignedRefusal, ResponsiveShellGate,
  GlobalBannerRegion, GlobalSurface, OfflineSurface,
  MfaReassertionProvider, MfaCodePrompt, SensitiveActionButton,
  AlarmList, PressureGaugeRow, GateRegisterTable,
  RoleMatrix,
  ImpactPreviewPanel, PaymentExtensionNotice,
  LedgerEntryTypeChip, CommitFinalityNote, ReservationChain, AppendOnlyNotice, AdjustmentDialog,
  EstimatedValueChip,
  BalanceMeter, ErrorClassBreakdown, GateConditionNotice, ConnectionRow,
  AuditDiffViewer, CorrelationIdChip, ActorChip, AuditActionCell, PolicyPanel,
  BellGlyph,
  VyraLockup,
} from '../src/index';
import {
  CONTRAST_MINIMUMS, CONTRAST_PAIRS, HIGH_CONTRAST_OVERRIDES, semanticContrast,
} from '../src/tokens/contrast';
import { PRIMITIVE_TOKENS, VIOLET } from '../src/tokens/primitives';
import {
  LIGHT_THEME_OVERRIDES, SEMANTIC_TOKENS, resolveSemantic, type SemanticTokenName,
} from '../src/tokens/semantics';
import { seriousAxeViolations } from './support/axe';
import { setReducedMotion } from './support/setup';
import { analyzeTokens } from '../../../scripts/fitness/lib/token-lint.mjs';

/**
 * P18.16 — the design-system conformance harness.
 *
 * ADR-0028 removed Storybook, so §23.6 is verified here instead. This file is
 * the gate: every primitive passes axe, keyboard traversal, contrast, reduced
 * motion, name/role/value and the token lint, and a coverage check makes adding
 * a primitive without an assertion fail.
 */

const ROOT = process.cwd();
const OPTIONS = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }];

/** Match the two-place rounding `checkContrast` uses, so the pinned ACR-003
 *  ratios are compared on the same footing as the gate itself. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Every primitive under test, with a representative render. */
const PRIMITIVES: Array<[string, React.ReactElement]> = [
  ['Button', <Button key="1">Go</Button>],
  ['TextInput', <TextInput key="2" label="Objetivo" />],
  ['TextArea', <TextArea key="3" label="Guidance" />],
  ['Select', <Select key="4" label="Canal" options={OPTIONS} />],
  ['Checkbox', <Checkbox key="5" label="Aceito" />],
  ['RadioGroup', <RadioGroup key="6" legend="Prioridade" name="p" options={OPTIONS} />],
  ['Switch', <Switch key="7" label="Ativo" checked={false} onChange={() => {}} />],
  ['Slider', <Slider key="8" label="Volume" min={0} max={10} value={5} onChange={() => {}} />],
  ['SegmentedControl', <SegmentedControl key="9" label="Visão" options={OPTIONS} value="a" onChange={() => {}} />],
  ['Combobox', <Combobox key="10" label="Campanha" options={OPTIONS} onChange={() => {}} />],
  ['Card', <Card key="11" title="Uso">body</Card>],
  ['Section', <Section key="12" heading="Visão geral">body</Section>],
  ['StatusChip', <StatusChip key="13" vocabulary="contentItem" state="RENDERING" />],
  ['Timestamp', <Timestamp key="14" value="2026-02-24T14:28:00.000Z" />],
  ['Icon', <Icon key="15" glyph={Check} label="Feito" />],
  ['BellGlyph', <BellGlyph key="15b" />],
  ['VyraLockup', <VyraLockup key="15c" />],
  ['EmptyState', <EmptyState key="16" kind="restricted" title="Conteúdo restrito" body="x" />],
  ['ErrorState', <ErrorState key="17" scope="page" code="not_found" />],
  ['Skeleton', <Skeleton key="18" loading>x</Skeleton>],
  ['InlineSpinner', <InlineSpinner key="19" label="Salvando" />],
  ['DeterminateProgress', <DeterminateProgress key="20" label="Upload" value={40} />],
  ['LiveStateChip', <LiveStateChip key="26" label="Renderizando" elapsedSeconds={42} />],
  ['Banner', <Banner key="21" scope="page" tone="warning" message="Atenção" />],
  ['CursorPagination', <CursorPagination key="22" kind="load-more" hasMore />],
  ['DestructiveConfirm', <DestructiveConfirm key="23" objectName="X" consequence="c" confirmLabel="Excluir" onConfirm={() => {}} />],
  ['LiveIndicator', <LiveRegion key="24" name="r"><LiveIndicator label="Ao vivo" /></LiveRegion>],
  ['Table', (
    <Table key="25" caption="Itens"
      columns={[{ key: 'n', header: 'Nome', truncation: 'none', render: () => 'x' }]}
      rows={[{ id: '1' }]} rowKey={(r: { id: string }) => r.id} />
  )],
  ['LineChart', (
    <LineChart key="27" width={320} height={160}
      series={{ id: 's1', label: 'Views', points: [{ x: '1', y: 10 }, { x: '2', y: null }, { x: '3', y: 20 }] }} />
  )],
  ['MultiLineChart', (
    <MultiLineChart key="28" width={320} height={160} series={[
      { id: 's1', label: 'Instagram', points: [{ x: '1', y: 10 }, { x: '2', y: 20 }] },
      { id: 's2', label: 'TikTok', points: [{ x: '1', y: 5 }, { x: '2', y: 15 }] },
      { id: 's3', label: 'YouTube', points: [{ x: '1', y: 8 }, { x: '2', y: null }] },
    ]} />
  )],
  ['AreaChart', (
    <AreaChart key="29" width={320} height={160}
      series={{ id: 's1', label: 'Consumo', points: [{ x: '1', y: 3 }, { x: '2', y: 6 }] }} />
  )],
  ['BarChart', (
    <BarChart key="30" width={320} height={160}
      series={{ id: 's1', label: 'Canais', points: [{ x: 'Instagram', y: 30 }, { x: 'TikTok', y: 12 }] }} />
  )],
  ['StackedBarChart', (
    <StackedBarChart key="31" width={320} height={160} series={[
      { id: 's1', label: 'Vídeo', points: [{ x: 'Semana 1', y: 4 }] },
      { id: 's2', label: 'Imagem', points: [{ x: 'Semana 1', y: 2 }] },
    ]} />
  )],
  ['Meter', <Meter key="32" label="Uso do plano" value={70} target={80} max={100} />],
  ['Sparkline', (
    <Sparkline key="33" series={{ id: 's1', label: 'Tendência', points: [{ x: '1', y: 1 }, { x: '2', y: 3 }] }} />
  )],
  ['CalendarHeatGrid', (
    <CalendarHeatGrid key="34" label="Atividade" max={10}
      cells={[{ date: '2026-02-01', value: 3 }, { date: '2026-02-02', value: null }]} />
  )],
  ['DataGrid', (
    <DataGrid key="35" caption="Itens"
      columns={[{ id: 'n', header: 'Nome', truncation: 'none', render: (r: { id: string; name: string }) => r.name, sortable: true }]}
      rows={[{ id: '1', name: 'Alpha' }, { id: '2', name: 'Beta' }]}
      rowKey={(r: { id: string; name: string }) => r.id} />
  )],
  ['MediaPlayer', (
    <MediaPlayer key="36" title="Vídeo de teste"
      source={{ url: 'https://cdn.example.com/v.mp4?Signature=abc&Key-Pair-Id=xyz', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }}
      onRequestRefresh={async (s) => s} />
  )],
  ['MediaComparisonPlayer', (
    <MediaComparisonPlayer key="37"
      left={{ title: 'v3', source: { url: 'https://cdn.example.com/v3.mp4?Signature=a&Key-Pair-Id=b', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } }}
      right={{ title: 'v2', source: { url: 'https://cdn.example.com/v2.mp4?Signature=a&Key-Pair-Id=b', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } }} />
  )],
  ['WaveformPlayer', (
    <WaveformPlayer key="38" title="Prévia de voz"
      source={{ url: 'https://cdn.example.com/a.mp3?Signature=a&Key-Pair-Id=b', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }}
      peaks={[0.2, 0.5, 0.8, 0.4, 0.1]} />
  )],
  ['UploadPrimitive', (
    <UploadPrimitive key="39" label="Enviar arquivo"
      constraints={{ acceptedTypes: ['application/pdf'], maxSizeBytes: 1024 }}
      items={[{ id: '1', name: 'brief.pdf', sizeBytes: 512, status: 'indexed' }]}
      onFilesSelected={() => {}} onCancel={() => {}} />
  )],
  ['ScriptEditor', (
    <ScriptEditor key="40"
      initialDocument={{ type: 'doc', content: [{ type: 'hook', content: [{ type: 'text', text: 'Abertura' }] }] }}
      onSave={async () => {}} />
  )],
  ['DragIntentProvider', (
    <DragIntentProvider key="41" targets={[{ id: 't1', label: 'Alvo', valid: true }]} onMoveIntent={async () => true}>
      <div />
    </DragIntentProvider>
  )],
  ['Draggable', (
    <DragIntentProvider key="42" targets={[{ id: 't1', label: 'Alvo', valid: true }]} onMoveIntent={async () => true}>
      <Draggable id="item-1" currentTargetId="t1" draggable>Cartão</Draggable>
    </DragIntentProvider>
  )],
  ['DropTarget', (
    <DragIntentProvider key="43" targets={[{ id: 't1', label: 'Alvo', valid: true }]} onMoveIntent={async () => true}>
      <DropTarget target={{ id: 't1', label: 'Alvo', valid: true }}>Coluna</DropTarget>
    </DragIntentProvider>
  )],
  ['MonthGrid', (
    <MonthGrid key="44" referenceDate="2026-02-15" timeZone="America/Sao_Paulo"
      items={[{ id: 'i1', title: 'Post Instagram', time: { instant: '2026-02-10T14:00:00.000Z', timeZone: 'America/Sao_Paulo' }, channel: 'instagram' }]} />
  )],
  ['WeekColumns', (
    <WeekColumns key="45" referenceDate="2026-02-15" timeZone="America/Sao_Paulo"
      items={[{ id: 'i1', title: 'Post', time: { instant: '2026-02-10T14:00:00.000Z', timeZone: 'America/Sao_Paulo' } }]} />
  )],
  ['AgendaList', (
    <AgendaList key="46" timeZone="America/Sao_Paulo"
      items={[{ id: 'i1', title: 'Post', time: { instant: '2026-02-10T14:00:00.000Z', timeZone: 'America/Sao_Paulo' } }]} />
  )],
  ['CalendarChip', (
    <CalendarChip key="47" item={{ id: 'i1', title: 'Post', time: { instant: '2026-02-10T14:00:00.000Z', timeZone: 'America/Sao_Paulo' } }} />
  )],
  ['CalendarTimezoneHeader', <CalendarTimezoneHeader key="48" timeZone="America/Sao_Paulo" />],
  ['AppShell', (
    <AppShell key="49" surface="portal" topbar={<span>Topo</span>} rail={<span>Rail</span>} pageTitle="Visão geral">
      <p>Conteúdo</p>
    </AppShell>
  )],
  ['NavRail', (
    <NavRail key="50" manifest={[{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }]}
      currentPath="/dashboard" collapsed={false} />
  )],
  ['ObjectTabs', (
    <ObjectTabs key="51" objectId="item-1" activeTabId="a"
      tabs={[{ id: 'a', label: 'Roteiro', objectId: 'item-1' }, { id: 'b', label: 'Vídeo', objectId: 'item-1' }]}
      onChange={() => {}} />
  )],
  ['Breadcrumbs', <Breadcrumbs key="52" collectionRoot={{ label: 'Conteúdo', href: '/content' }} objectLabel="Item 1" />],
  ['RailCollapseToggle', <RailCollapseToggle key="53" collapsed={false} onToggle={() => {}} />],
  ['ShellDataRegion', <ShellDataRegion key="54" loading={false}><p>Dado</p></ShellDataRegion>],
  ['CommandPalette', (
    <CommandPalette key="55" open surface="studio" onClose={() => {}}
      manifest={[{ id: 'studio-overview', path: '/overview', surface: 'studio', label: 'Operações', l1: 'Operations' }]}
      onNavigate={() => {}} query="" onQueryChange={() => {}} />
  )],
  ['NotificationBell', <NotificationBell key="56" unreadCount={3} onOpen={() => {}} />],
  ['NotificationPanel', (
    <NotificationPanel key="57" open onClose={() => {}}
      items={[{ id: 'n1', type: 'approval', message: 'Aprovação pendente', createdAt: '2026-02-10T10:00:00.000Z', read: false, objectHref: '/x' }]}
      onMarkRead={() => {}} onMarkAllRead={() => {}} onOpenItem={() => {}} />
  )],
  ['AccountMenu', (
    <AccountMenu key="58" open onClose={() => {}} userName="Ana" surface="studio"
      theme="dark" onThemeChange={() => {}} profileHref="/account/profile" onSignOut={() => {}} />
  )],
  ['SessionExpiryBanner', <SessionExpiryBanner key="59" secondsRemaining={30} warningMarginSeconds={60} onExtend={() => {}} />],
  ['SessionRevokedNotice', <SessionRevokedNotice key="60" onSignInAgain={() => {}} />],
  ['AdaptiveRail', (
    <AdaptiveRail key="61" breakpoint="lg"
      manifest={[{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }]}
      currentPath="/dashboard" collapsed={false} />
  )],
  ['OffCanvasRail', (
    <OffCanvasRail key="62" open={false} onOpenChange={() => {}}
      manifest={[{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }]}
      currentPath="/dashboard" collapsed={false} />
  )],
  ['BottomTabBar', (
    <BottomTabBar key="63"
      items={[{ id: 'portal-dashboard', path: '/dashboard', surface: 'portal', label: 'Visão geral', l1: 'Overview' }]}
      currentPath="/dashboard" />
  )],
  ['DesignedRefusal', <DesignedRefusal key="64" portalHref="/portal" />],
  ['ResponsiveShellGate', (
    <ResponsiveShellGate key="65" surface="portal" breakpoint="xs" portalHref="/portal"><p>Conteúdo</p></ResponsiveShellGate>
  )],
  ['GlobalBannerRegion', (
    <GlobalBannerRegion key="66" surface="portal" conditions={[{ type: 'entitlement_exhausted', onAction: () => {} }]} />
  )],
  ['GlobalSurface', <GlobalSurface key="67" kind="not_found" screenId="portal-content-item" />],
  ['OfflineSurface', <OfflineSurface key="68" onRetry={() => {}} />],
  // P23 — Control primitives.
  ['MfaCodePrompt', (
    <MfaCodePrompt key="69" open onClose={() => {}} onVerified={async () => {}} verifyCode={async () => true} />
  )],
  ['SensitiveActionButton', (
    <MfaReassertionProvider key="70">
      <SensitiveActionButton
        action="role_change" actorLabel="ana@vyra.test" label="Alterar papel"
        verifyCode={async () => true} onConfirmed={() => {}}
      />
    </MfaReassertionProvider>
  )],
  ['AlarmList', (
    <AlarmList key="71" alarms={[{ id: 'a1', name: 'API 5xx rate', severity: 'high', condition: '> 1%', runbookHref: '/runbooks/x' }]} />
  )],
  ['PressureGaugeRow', <PressureGaugeRow key="72" />],
  ['GateRegisterTable', <GateRegisterTable key="73" />],
  ['RoleMatrix', <RoleMatrix key="74" />],
  ['ImpactPreviewPanel', (
    <ImpactPreviewPanel
      key="75"
      result={{ affected: [{ tenantId: 't1', tenantName: 'Acme', consumedSeconds: 500 }], affectedCount: 1 }}
      acknowledged={false}
      onAcknowledgedChange={() => {}}
    />
  )],
  ['PaymentExtensionNotice', <PaymentExtensionNotice key="76" />],
  ['LedgerEntryTypeChip', <LedgerEntryTypeChip key="77" entryType="commit" />],
  ['CommitFinalityNote', <CommitFinalityNote key="78" entryType="commit" />],
  ['ReservationChain', (
    <ReservationChain
      key="79"
      generationAttemptId="attempt-1"
      entries={[{ id: 'e1', cycleId: 'c1', entryType: 'reserve', seconds: 60, direction: 'debit', reasonCode: 'render_start', createdAt: '2026-01-01T00:00:00Z', createdBy: 'system', generationAttemptId: 'attempt-1', reservationId: 'r1' }]}
    />
  )],
  ['AppendOnlyNotice', <AppendOnlyNotice key="80" />],
  ['AdjustmentDialog', (
    <MfaReassertionProvider key="81">
      <AdjustmentDialog open actorLabel="ana@vyra.test" onClose={() => {}} verifyCode={async () => true} onSubmit={async () => {}} />
    </MfaReassertionProvider>
  )],
  ['EstimatedValueChip', (
    <EstimatedValueChip key="82" formatted="$0.50" entry={{ source: 'estimated', amountMicros: '500000', costUnavailableReason: null }} />
  )],
  ['BalanceMeter', (
    <BalanceMeter
      key="83"
      snapshot={{ provider: 'heygen', providerMode: 'mock', status: 'mock', observedAt: '2026-01-01T00:00:00Z', balanceMicros: '5000000', balanceCurrency: 'USD', balanceReason: null, capabilityNote: 'mock mode' }}
    />
  )],
  ['ErrorClassBreakdown', <ErrorClassBreakdown key="84" />],
  ['GateConditionNotice', <GateConditionNotice key="85" gate="GATE-MT01" />],
  ['ConnectionRow', (
    <table key="86"><tbody><ConnectionRow connection={{ id: 'c1', platform: 'instagram', status: 'expiring', tokenExpiresAt: null, healthCheckFailedReason: null }} /></tbody></table>
  )],
  ['AuditDiffViewer', <AuditDiffViewer key="87" before={{ status: 'ADMIN' }} after={{ status: 'SUPER_ADMIN' }} />],
  ['CorrelationIdChip', <CorrelationIdChip key="88" correlationId="corr-123" />],
  ['ActorChip', <ActorChip key="89" row={{ actorUserId: 'u1', actorType: 'internal' }} />],
  ['AuditActionCell', <AuditActionCell key="90" action="role_changed" />],
  ['PolicyPanel', <PolicyPanel key="91" mfaMandatoryRoles={['SUPER_ADMIN', 'ADMIN']} reassertionWindowSeconds={300} />],
];

describe('AC-1 — axe: zero serious or critical violations, per primitive', () => {
  it.each(PRIMITIVES)('%s', async (_name, element) => {
    const { container } = render(element);
    const violations = await seriousAxeViolations(container);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  }, 30_000);

  it('a composed region passes too', async () => {
    const { container } = render(
      <Section heading="Solicitações">
        <Card title="Resumo">
          <StatusChip vocabulary="contentItem" state="SCRIPT_REVIEW" />
          <TextInput label="Objetivo" />
          <Button>Enviar</Button>
        </Card>
      </Section>,
    );
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);

  it('coverage: every exported component has an assertion here', () => {
    // Components are exported as functions with a capitalised name.
    // ADR-0035/P24.06 — the light barrel plus the five heavy-family entry
    // points together are the whole exported surface; a component moving
    // behind a heavy subpath must not silently drop out of this coverage
    // check.
    const surfaces = { ...ui, ...heavyCharts, ...heavyGrid, ...heavyEditor, ...heavyPlayer, ...heavyDrag, ...heavyCalendar };
    const exported = Object.entries(surfaces)
      .filter(([name, value]) => /^[A-Z]/.test(name) && typeof value === 'function')
      .map(([name]) => name)
      // Providers, hooks-in-disguise and error classes are not renderable leaves.
      .filter((name) => !/Provider|Error$|^L[A-Z]|^Grid$|^ReadingColumn$|^ScrollRegion$|^Density|^Overlay$|^Toast|^LiveRegion(Announcer)?$|^Field$|^Form|^ErrorSummary$|^MetricCard$|^ActionCard$|^ChannelMark$|^VyraMark$|^StatusIcon$/.test(name));

    const asserted = new Set(PRIMITIVES.map(([name]) => name));
    const missing = exported.filter((name) => !asserted.has(name));
    expect(missing, `these primitives have no axe assertion: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('AC-2 — keyboard traversal', () => {
  it('every interactive element is reachable in DOM order', async () => {
    const user = userEvent.setup();
    render(
      <>
        <TextInput label="Primeiro" />
        <Checkbox label="Segundo" />
        <Button>Terceiro</Button>
      </>,
    );
    await user.tab();
    expect(screen.getByLabelText('Primeiro')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('Segundo')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Terceiro' })).toHaveFocus();
  });

  it('no trap exists outside a modal', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button>Antes</Button>
        <Card title="Grupo"><Button>Dentro</Button></Card>
        <Button>Depois</Button>
      </>,
    );
    await user.tab(); await user.tab(); await user.tab();
    expect(screen.getByRole('button', { name: 'Depois' })).toHaveFocus();
  });

  it('focus returns correctly from an overlay', async () => {
    const user = userEvent.setup();
    function H() {
      const [open, setOpen] = useState(false);
      return (
        <OverlayProvider>
          <Button onClick={() => setOpen(true)}>Abrir</Button>
          <Overlay kind="dialog" open={open} onClose={() => setOpen(false)} title="Diálogo"
            footer={<Button onClick={() => setOpen(false)}>Fechar</Button>} />
        </OverlayProvider>
      );
    }
    render(<H />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(opener).toHaveFocus();
  });
});

describe('AC-3 — contrast gate over the canonical theme', () => {
  it('carbon is fully conformant', () => {
    const failures = checkContrast('dark');
    expect(
      failures.map((f) => `${f.foreground} on ${f.background} = ${f.actual}`).join('\n'),
    ).toBe('');
  });

  it('AC-2 — no component branches on the theme', () => {
    // §4.6: light is a remap, not a second design. A component that asks which
    // theme is active has re-introduced the second design the remap exists to
    // prevent. The token layer is allowed to know; components are not.
    const TOKEN_LAYER = ['src/tokens/'];
    const offenders: string[] = [];
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = join(dir, e.name);
        if (e.isDirectory()) return walk(full);
        return /\.tsx?$/.test(e.name) ? [full] : [];
      });

    for (const file of walk(join(ROOT, 'packages/ui/src'))) {
      const rel = file.slice(file.indexOf('packages/ui/') + 'packages/ui/'.length);
      if (TOKEN_LAYER.some((p) => rel.startsWith(p))) continue;
      const source = readFileSync(file, 'utf8');
      for (const pattern of [
        /prefers-color-scheme/,
        /data-theme/,
        /\btheme\s*===\s*['"](dark|light)['"]/,
        /\bresolveSemantic\s*\(/,
      ]) {
        if (pattern.test(source)) offenders.push(`${rel} matches ${pattern}`);
      }
    }
    expect(offenders.join('\n')).toBe('');
  });

  it('light is fully conformant (ACR-003 applied)', () => {
    const failures = checkContrast('light');
    expect(
      failures.map((f) => `${f.foreground} on ${f.background} = ${f.actual}`).join('\n'),
    ).toBe('');
  });

  it('ACR-003 is recorded as accepted, so the gate above is load-bearing', () => {
    // The gate is only meaningful if the decision behind it is canonical. If
    // someone reverts the ACR to a proposal, this fails and the palette change
    // has to be re-justified rather than quietly inherited.
    const acr = readFileSync(
      join(ROOT, 'docs/architecture/change-requests/ACR-003-light-theme-contrast-gap.md'), 'utf8',
    );
    expect(acr).toContain('ACCEPTED — applied');
    expect(acr).not.toContain('PROPOSED — pending approval');
  });

  /**
   * ACR-003 Tier B, pair by pair.
   *
   * `checkContrast` above already fails on any regression, but it proves only
   * "nothing is below the line". These cases pin the eight approved values to
   * the ratios the ACR was approved on, so a later palette edit that happens to
   * stay above 4.5 still has to come back through an ACR.
   */
  describe('AC-3b — the eight ACR-003 pairs, at the approved ratios', () => {
    const APPROVED: ReadonlyArray<readonly [SemanticTokenName, string, number, number]> = [
      ['status-success-text', '#197E53', 5.06, 4.54],
      ['status-warning-text', '#976508', 5.02, 4.51],
      ['status-danger-text', '#E00300', 5.02, 4.51],
      ['status-info-text', '#006DD7', 5.04, 4.52],
      ['status-neutral-text', '#647179', 5.02, 4.51],
      ['status-active-text', '#557510', 5.33, 4.79],
      ['status-identity-text', '#6D28D9', 7.1, 6.38],
      ['accent-text', '#557510', 5.33, 4.79],
    ];

    it.each(APPROVED)('%s is %s at %s / %s over surface-1 / surface-2', (role, hex, s1, s2) => {
      expect(resolveSemantic(role, 'light')).toBe(hex);
      expect(round2(semanticContrast(role, 'surface-1', 'light'))).toBe(s1);
      expect(round2(semanticContrast(role, 'surface-2', 'light'))).toBe(s2);
      expect(s2).toBeGreaterThanOrEqual(CONTRAST_MINIMUMS.bodyText);
    });

    it('the accent fill carries white at the body-text line', () => {
      expect(resolveSemantic('accent-solid', 'light')).toBe('#557510');
      expect(resolveSemantic('text-on-accent', 'light')).toBe('#FFFFFF');
      expect(round2(semanticContrast('text-on-accent', 'accent-solid', 'light'))).toBe(5.33);
    });

    it('identity stays on the sanctioned violet scale', () => {
      // §4.5 permits violet only for the four named families. The light remap
      // must not smuggle in an unsanctioned purple.
      expect(Object.values(VIOLET)).toContain(resolveSemantic('status-identity-text', 'light'));
    });

    it('the raised prefers-contrast set is evaluated, not just declared', () => {
      // P18.02 AC-5. The raised pairs must be *in* the checked set; a declared
      // override table that nothing evaluates is decorative.
      const raised = CONTRAST_PAIRS.filter((p) => p.rule.includes('prefers-contrast'));
      expect(raised.length).toBeGreaterThan(0);
      for (const theme of ['dark', 'light'] as const) {
        for (const pair of raised) {
          expect(
            round2(semanticContrast(pair.foreground, pair.background, theme)),
            `${pair.foreground} on ${pair.background} (${theme})`,
          ).toBeGreaterThanOrEqual(pair.minimum);
        }
      }
    });

    it('AC-5 / ACR-004 — prefers-contrast: more never lowers contrast, any role, any theme', () => {
      // The full invariant, borders included. This assertion is what found the
      // ACR-004 defect: before the fix, `border-default -> border-strong` went
      // 1.36 -> 1.01 in light, so high-contrast mode *erased* the border for the
      // users who asked for more contrast. It is deliberately unscoped now.
      const ALL_SURFACES: SemanticTokenName[] = [
        'bg-base', 'surface-1', 'surface-2', 'surface-3', 'surface-4',
      ];
      for (const theme of ['dark', 'light'] as const) {
        for (const [from, to] of Object.entries(HIGH_CONTRAST_OVERRIDES)) {
          for (const bg of ALL_SURFACES) {
            const before = round2(semanticContrast(from as SemanticTokenName, bg, theme));
            const after = round2(semanticContrast(to as SemanticTokenName, bg, theme));
            expect(after, `${from} -> ${to} on ${bg} (${theme}): ${before} -> ${after}`)
              .toBeGreaterThanOrEqual(before);
          }
        }
      }
    });

    it('ACR-004 — border-strong carries 3:1 on every light surface', () => {
      expect(resolveSemantic('border-strong', 'light')).toBe('rgba(8,9,10,0.45)');
      for (const bg of ['bg-base', 'surface-1', 'surface-2', 'surface-3', 'surface-4'] as const) {
        expect(round2(semanticContrast('border-strong', bg, 'light')), bg)
          .toBeGreaterThanOrEqual(CONTRAST_MINIMUMS.iconsAndControlBoundaries);
      }
      // Dark is untouched by ACR-004 and stays on the canonical white-at-18%.
      expect(resolveSemantic('border-strong', 'dark')).toBe('rgba(255,255,255,0.18)');
    });

    it('turns red on a seeded token change that breaks a minimum', () => {
      // P18.02 verification gate. A gate that has only ever been observed green
      // is not known to be a gate. Seed the pre-ACR-003 value back in and prove
      // the real `checkContrast` reports it, then restore.
      const original = LIGHT_THEME_OVERRIDES['status-success-text'];
      try {
        LIGHT_THEME_OVERRIDES['status-success-text'] = { primitive: 'success-text', use: 'seeded' };
        const failures = checkContrast('light');
        expect(failures.map((f) => f.foreground)).toContain('status-success-text');
        expect(failures.find((f) => f.foreground === 'status-success-text')!.actual)
          .toBeLessThan(CONTRAST_MINIMUMS.bodyText);
      } finally {
        LIGHT_THEME_OVERRIDES['status-success-text'] = original;
      }
      // Restored, and green again — the seed left nothing behind.
      expect(checkContrast('light')).toEqual([]);
    });

    it('ACR-004 is recorded as accepted, so the border gate is load-bearing', () => {
      const acr = readFileSync(
        join(ROOT, 'docs/architecture/change-requests/ACR-004-border-strong-light-remap.md'), 'utf8',
      );
      expect(acr).toContain('ACCEPTED — applied');
      expect(acr).not.toContain('PROPOSED — pending approval');
    });

    it('dark keeps every one of these roles unchanged', () => {
      // ACR-003 is a light-only change. Carbon is canonical and must not drift.
      for (const [role] of APPROVED) {
        expect(resolveSemantic(role, 'dark'), role).toBe(SEMANTIC_TOKENS[role].primitive
          ? PRIMITIVE_TOKENS[SEMANTIC_TOKENS[role].primitive!]
          : SEMANTIC_TOKENS[role].value);
      }
      expect(resolveSemantic('accent-solid', 'dark')).toBe('#B2EE2F');
      expect(resolveSemantic('text-on-accent', 'dark')).toBe('#0A0D04');
    });
  });
});

describe('AC-4 — reduced motion gate', () => {
  it('no computed duration exceeds 1ms except sanctioned opacity fades', () => {
    setReducedMotion(true);
    for (const pattern of MOTION_PATTERNS) {
      const spec = MOTION_SPECS[pattern]();
      if (spec.property === 'opacity') {
        expect(spec.durationMs, pattern).toBeLessThanOrEqual(120);
      } else {
        expect(spec.durationMs, pattern).toBe(1);
      }
    }
  });
});

describe('AC-5 — screen-reader name/role/value snapshots', () => {
  it('matches the recorded snapshot', () => {
    const snapshot: Record<string, { role: string; name: string; value?: string }> = {};

    const { unmount: u1 } = render(<Switch label="Ativo" checked onChange={() => {}} />);
    const sw = screen.getByRole('switch');
    snapshot.Switch = { role: 'switch', name: sw.getAttribute('aria-label')!, value: sw.getAttribute('aria-checked')! };
    u1();

    const { unmount: u2 } = render(<Slider label="Volume" min={0} max={10} value={7} onChange={() => {}} />);
    const sl = screen.getByLabelText('Volume');
    snapshot.Slider = { role: 'slider', name: 'Volume', value: sl.getAttribute('aria-valuenow')! };
    u2();

    const { unmount: u3 } = render(<Combobox label="Campanha" options={OPTIONS} onChange={() => {}} />);
    const cb = screen.getByRole('combobox');
    snapshot.Combobox = { role: 'combobox', name: 'Campanha', value: cb.getAttribute('aria-expanded')! };
    u3();

    // A change to any accessible name is a deliberate update to this object.
    expect(snapshot).toEqual({
      Switch: { role: 'switch', name: 'Ativo', value: 'true' },
      Slider: { role: 'slider', name: 'Volume', value: '7' },
      Combobox: { role: 'combobox', name: 'Campanha', value: 'false' },
    });
  });
});

describe('AC-6 — the token lint runs as one gate', () => {
  it('is green across packages/ui and apps/web', () => {
    const violations = analyzeTokens(ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('no component imports Lucide directly outside the icon layer (P18.07 AC-3)', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', 'dist', 'test'].includes(entry.name)) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) { walk(full); continue; }
        if (!/\.tsx?$/.test(entry.name)) continue;
        const rel = full.replace(`${ROOT}/`, '');
        if (rel.startsWith('packages/ui/src/icons/')) continue;
        if (/from\s+'lucide-react'/.test(readFileSync(full, 'utf8'))) offenders.push(rel);
      }
    };
    walk(join(ROOT, 'packages/ui/src'));
    walk(join(ROOT, 'apps/web/src'));
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});

describe('AC-7 — PD-10: accessibility is structural and blocking', () => {
  it('the harness runs in the blocking unit stage', () => {
    const stages = readFileSync(join(ROOT, 'scripts/ci/stages.mjs'), 'utf8');
    expect(stages).toContain("script: 'test:all'");
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['test:all']).toContain('test:ui');
  });

  it('the token lint runs in the blocking security/static stage', () => {
    const suite = readFileSync(join(ROOT, 'scripts/fitness/run-all.mjs'), 'utf8');
    expect(suite).toContain('token-lint');
  });

  it('ADR-0028 holds: no Storybook page-story file exists', () => {
    const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
    const stories = tracked.filter((f) => /\.stories\.(t|j)sx?$/.test(f) || /\.storybook\//.test(f));
    expect(stories, `Storybook artefacts found: ${stories.join(', ')}`).toEqual([]);
  });

  it('no forbidden component framework or icon pack is a dependency', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'packages/ui/package.json'), 'utf8'));
    const declared = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const banned of [
      '@mui/material', 'antd', '@chakra-ui/react', '@mantine/core', 'bootstrap',
      'react-icons', '@heroicons/react', 'storybook', '@storybook/react',
    ]) {
      expect(declared, `${banned} is not permitted`).not.toContain(banned);
    }
  });
});
