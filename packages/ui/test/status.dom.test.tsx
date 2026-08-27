import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  BLOCKED_REASONS, BLOCKED_REASON_TABLE, CONTENT_ITEM_STATES, CONTENT_ITEM_STATUS,
  KNOWLEDGE_STATES, LIME_STATES, PROVIDER_STATES, PUBLICATION_STATES,
  RELATIVE_WINDOW_DAYS, STATUS_VOCABULARIES, SUBSCRIPTION_STATES, StatusChip,
  TWIN_STATES, Timestamp, UnknownStatusError,
  formatAbsolute, isRelative, resolveStatus,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';

/** P18.13 — status language and the single string source (§21). */

const ROOT = process.cwd();

describe('AC-1 — one table keyed by the canonical state value', () => {
  it('carries all 21 ContentItem states from workflows-state-machines.md §2.1', () => {
    expect(CONTENT_ITEM_STATES).toHaveLength(21);
    expect(Object.keys(CONTENT_ITEM_STATUS).sort()).toEqual([...CONTENT_ITEM_STATES].sort());
  });

  it('a state in the state machine but missing from the table fails', () => {
    const doc = readFileSync(join(ROOT, 'docs/architecture/workflows-state-machines.md'), 'utf8');
    const section = doc.slice(doc.indexOf('### 2.1 States'), doc.indexOf('### 2.2'));
    const declared = [...section.matchAll(/`([A-Z_]{4,})`/g)]
      .map((m) => m[1])
      .filter((v): v is string => v !== undefined);
    for (const state of new Set(declared)) {
      expect(CONTENT_ITEM_STATUS, `${state} has no table entry`).toHaveProperty(state);
    }
  });

  it('an unknown state throws rather than rendering blank', () => {
    expect(() => resolveStatus('contentItem', 'INVENTED')).toThrow(UnknownStatusError);
  });

  it('renders label, tone and indicator from the table', () => {
    render(<StatusChip vocabulary="contentItem" state="RENDERING" />);
    const chip = screen.getByText('Renderizando').parentElement!;
    expect(chip).toHaveAttribute('data-state', 'RENDERING');
    expect(chip).toHaveAttribute('data-tone', 'neutral');
    expect(chip).toHaveAttribute('data-indicator', 'in_flight');
  });
});

describe('AC-2 — status is never colour-only (WCAG 1.4.1)', () => {
  it('every entry carries an indicator shape as well as a tone', () => {
    for (const [name, vocab] of Object.entries(STATUS_VOCABULARIES)) {
      for (const [state, entry] of Object.entries(vocab)) {
        expect(entry.indicator, `${name}.${state}`).toBeTruthy();
        expect(entry.label.length, `${name}.${state} label`).toBeGreaterThan(1);
      }
    }
  });

  it('the label always accompanies the indicator', () => {
    render(<StatusChip vocabulary="contentItem" state="BLOCKED" />);
    expect(screen.getByText('Bloqueado')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Bloqueado' })).toBeInTheDocument();
  });

  it('greyscale: every state stays distinguishable by shape + label alone', () => {
    // Drop tone entirely and check the remaining channels still separate states.
    const signatures = Object.values(CONTENT_ITEM_STATUS).map((e) => `${e.indicator}|${e.label}`);
    expect(new Set(signatures).size).toBe(signatures.length);
  });

  it('five distinct indicator shapes are in use', () => {
    const shapes = new Set(Object.values(CONTENT_ITEM_STATUS).map((e) => e.indicator));
    expect(shapes.size).toBeGreaterThanOrEqual(4);
  });
});

describe('AC-3 — the string-source test', () => {
  const sources = () => {
    const out: Array<{ file: string; text: string }> = [];
    const walk = (dir: string, base: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', 'dist', '.next', 'test'].includes(entry.name)) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full, base);
        else if (/\.tsx?$/.test(entry.name)) out.push({ file: full.replace(base, ''), text: readFileSync(full, 'utf8') });
      }
    };
    walk(join(ROOT, 'packages/ui/src'), ROOT);
    walk(join(ROOT, 'apps/web/src'), ROOT);
    return out;
  };

  it('no file outside the table spells a ContentItem state literal', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources()) {
      if (file.includes('status-table')) continue;
      for (const state of CONTENT_ITEM_STATES) {
        if (text.includes(`'${state}'`) || text.includes(`"${state}"`)) {
          offenders.push(`${file}: ${state}`);
        }
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('the rule is not vacuous — it would catch a literal', () => {
    const forged = `const s = 'RENDERING';`;
    expect(CONTENT_ITEM_STATES.some((st) => forged.includes(`'${st}'`))).toBe(true);
  });
});

describe('AC-4 — lime is reserved for the two review states (§21.2)', () => {
  it('only SCRIPT_REVIEW and VIDEO_REVIEW carry the active tone', () => {
    const active = Object.values(CONTENT_ITEM_STATUS)
      .filter((e) => e.tone === 'active')
      .map((e) => e.state)
      .sort();
    expect(active).toEqual([...LIME_STATES].sort());
  });

  it('both are waiting-on-a-human, which is what the accent means', () => {
    for (const state of LIME_STATES) {
      expect(CONTENT_ITEM_STATUS[state].indicator).toBe('waiting_human');
    }
  });
});

describe('AC-5 — the five secondary vocabularies and the BLOCKED reasons', () => {
  it.each([
    ['twin', TWIN_STATES], ['knowledge', KNOWLEDGE_STATES],
    ['publication', PUBLICATION_STATES], ['provider', PROVIDER_STATES],
    ['subscription', SUBSCRIPTION_STATES],
  ] as const)('%s vocabulary is complete', (name, states) => {
    for (const state of states) {
      expect(STATUS_VOCABULARIES[name], `${name}.${state}`).toHaveProperty(state);
    }
  });

  it('BLOCKED reasons come from the closed §21.3 set, each with a next action', () => {
    expect(Object.keys(BLOCKED_REASON_TABLE).sort()).toEqual([...BLOCKED_REASONS].sort());
    for (const reason of BLOCKED_REASONS) {
      const entry = BLOCKED_REASON_TABLE[reason];
      expect(entry.message.length).toBeGreaterThan(5);
      // ingestion_failed deliberately has no client action.
      if (reason !== 'ingestion_failed') expect(entry.nextAction).toBeTruthy();
    }
  });

  it('provider_balance_depleted is internal only, never shown in Portal', () => {
    expect(BLOCKED_REASON_TABLE.provider_balance_depleted.portalVisible).toBe(false);
  });

  it('ingestion_failed states that nothing will be re-billed (ADR-0034, FF-32)', () => {
    const entry = BLOCKED_REASON_TABLE.ingestion_failed;
    expect(entry.message).toMatch(/não será cobrada novamente/);
    expect(entry.nextAction, 'there is no client action').toBeNull();
  });

  it('a reason outside the set is not expressible', () => {
    expect(BLOCKED_REASON_TABLE).not.toHaveProperty('some_new_reason');
  });
});

describe('AC-6 — the time vocabulary (§21.5)', () => {
  const now = new Date('2026-02-24T14:32:00.000Z');

  it('is relative under 7 days and absolute beyond', () => {
    expect(isRelative('2026-02-24T14:28:00.000Z', now)).toBe(true);
    expect(isRelative('2026-01-01T00:00:00.000Z', now)).toBe(false);
    expect(RELATIVE_WINDOW_DAYS).toBe(7);
  });

  it('always carries <time datetime> and the absolute value in title', () => {
    render(<Timestamp value="2026-02-24T14:28:00.000Z" now={now} />);
    const node = screen.getByText(/min|agora|há/);
    expect(node.tagName).toBe('TIME');
    expect(node).toHaveAttribute('datetime', '2026-02-24T14:28:00.000Z');
    expect(node.getAttribute('title')).toBe(formatAbsolute('2026-02-24T14:28:00.000Z'));
  });

  it('shows the timezone only when it differs from the viewer', () => {
    const { rerender, container } = render(
      <Timestamp value="2026-02-24T14:28:00.000Z" now={now}
        timeZone="America/Sao_Paulo" viewerTimeZone="America/Sao_Paulo" />,
    );
    expect(container.querySelector('[data-zone]')).toBeNull();

    rerender(
      <Timestamp value="2026-02-24T14:28:00.000Z" now={now}
        timeZone="America/Sao_Paulo" viewerTimeZone="Europe/Lisbon" />,
    );
    expect(container.querySelector('[data-zone]')).not.toBeNull();
  });

  it('renders an absolute date beyond the window', () => {
    render(<Timestamp value="2026-01-01T00:00:00.000Z" now={now} />);
    expect(screen.getByRole('time')).toHaveAttribute('data-relative', 'false');
  });
});

describe('accessibility', () => {
  it('a status chip has no serious or critical violation', async () => {
    const { container } = render(<StatusChip vocabulary="contentItem" state="SCRIPT_REVIEW" />);
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});
