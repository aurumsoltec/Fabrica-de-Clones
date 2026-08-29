import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  AuditActionCell, AuditDiffViewer, BlankRedactionError, CorrelationIdChip, PolicyPanel,
  assertNoBlankRedaction, formatAuditMetadataValue, isSensitiveAuditAction,
} from '../src/index';

/** P23.09 — audit explorer and security surface (FF-20, ADR-0024). */

describe('AC-3/FF-20/EX-P23-05 — a redacted field renders "[redacted]", never blank', () => {
  it('a credential-shaped key redacts even when its value looks harmless', () => {
    expect(formatAuditMetadataValue('apiKey', 'looks-fine')).toBe('[redacted]');
    expect(formatAuditMetadataValue('sessionToken', 'abc')).toBe('[redacted]');
  });

  it('a credential-shaped key redacts even when the value is entirely absent — never a blank cell', () => {
    expect(formatAuditMetadataValue('password', undefined)).toBe('[redacted]');
  });

  it('a genuinely absent, non-sensitive field renders an explicit em dash, distinct from redaction', () => {
    expect(formatAuditMetadataValue('note', undefined)).toBe('—');
    expect(formatAuditMetadataValue('note', undefined)).not.toBe('[redacted]');
  });

  it('an ordinary field renders its real value', () => {
    expect(formatAuditMetadataValue('status', 'suspended')).toBe('suspended');
  });

  it('the diff viewer renders "[redacted]" for a sensitive key across before/after', () => {
    render(<AuditDiffViewer before={{ apiKey: 'x' }} after={{ apiKey: 'y' }} />);
    const cells = screen.getAllByText('[redacted]');
    expect(cells).toHaveLength(2);
  });

  it('assertNoBlankRedaction passes against the real diff viewer output', () => {
    const { container } = render(<AuditDiffViewer before={{ apiKey: 'x' }} after={{ status: 'active' }} />);
    expect(() => assertNoBlankRedaction(container)).not.toThrow();
  });

  it('(seeded) a blank redacted cell turns the assertion red, naming the field', () => {
    const { container } = render(
      <table>
        <tbody>
          <tr>
            <td data-redacted="true" data-field="apiKey"> </td>
          </tr>
        </tbody>
      </table>,
    );
    expect(() => assertNoBlankRedaction(container)).toThrow(BlankRedactionError);
    expect(() => assertNoBlankRedaction(container)).toThrow(/apiKey/);
  });
});

describe('AC-2 — sensitive-action entries are visually elevated', () => {
  it('consent_revoked, role_changed and session_revoked are the sensitive set', () => {
    expect(isSensitiveAuditAction('consent_revoked')).toBe(true);
    expect(isSensitiveAuditAction('role_changed')).toBe(true);
    expect(isSensitiveAuditAction('session_revoked')).toBe(true);
    expect(isSensitiveAuditAction('tenant_status_changed')).toBe(false);
  });

  it('a sensitive action renders with the elevated marker; an ordinary one does not', () => {
    render(
      <>
        <AuditActionCell action="role_changed" />
        <AuditActionCell action="tenant_status_changed" />
      </>,
    );
    expect(screen.getByText('role_changed')).toHaveAttribute('data-elevated', 'true');
    expect(screen.getByText('tenant_status_changed')).not.toHaveAttribute('data-elevated');
  });
});

describe('correlation id renders as a searchable chip, or an explicit dash when absent', () => {
  it('renders the correlation id', () => {
    render(<CorrelationIdChip correlationId="corr-123" />);
    expect(screen.getByText('corr-123')).toHaveAttribute('data-correlation-id', 'corr-123');
  });

  it('renders a dash, not blank, when absent', () => {
    render(<CorrelationIdChip correlationId={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('§33.10 — the security policy panel is read-only, sourced from configuration', () => {
  it('renders the MFA-mandatory roles and the re-assertion window as plain data, no form control', () => {
    render(<PolicyPanel mfaMandatoryRoles={['SUPER_ADMIN', 'ADMIN']} reassertionWindowSeconds={300} />);
    expect(screen.getByText('SUPER_ADMIN, ADMIN')).toBeInTheDocument();
    expect(screen.getByText('300s')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
