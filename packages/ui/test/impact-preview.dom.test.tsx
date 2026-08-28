import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ImpactPreviewPanel, computeImpactPreview, type TenantConsumption } from '../src/index';

/** P23.05 AC-2 — EX-P23-06: the change-impact preview and explicit acknowledgement. */

const TENANTS: TenantConsumption[] = [
  { tenantId: 't-1', tenantName: 'Acme', consumedSeconds: 500 },
  { tenantId: 't-2', tenantName: 'Bravo', consumedSeconds: 100 },
  { tenantId: 't-3', tenantName: 'Charlie', consumedSeconds: 900 },
];

describe('computeImpactPreview', () => {
  it('names exactly the tenants whose consumption exceeds the proposed entitlement', () => {
    const result = computeImpactPreview(TENANTS, 400);
    expect(result.affectedCount).toBe(2);
    expect(result.affected.map((t) => t.tenantId)).toEqual(['t-1', 't-3']);
  });

  it('no tenant is affected when the proposed entitlement covers every consumption', () => {
    const result = computeImpactPreview(TENANTS, 1000);
    expect(result.affectedCount).toBe(0);
  });

  it('a consumption exactly equal to the entitlement is not "exceeding" it', () => {
    const result = computeImpactPreview([{ tenantId: 't-1', tenantName: 'Acme', consumedSeconds: 400 }], 400);
    expect(result.affectedCount).toBe(0);
  });
});

describe('ImpactPreviewPanel — explicit acknowledgement naming the count', () => {
  it('renders no acknowledgement control when nothing is affected', () => {
    render(<ImpactPreviewPanel result={{ affected: [], affectedCount: 0 }} acknowledged={false} onAcknowledgedChange={() => {}} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText(/nenhum impacto/i)).toBeInTheDocument();
  });

  it('the acknowledgement checkbox names the exact affected count', () => {
    const onChange = vi.fn();
    render(
      <ImpactPreviewPanel
        result={{ affected: TENANTS.slice(0, 2), affectedCount: 2 }}
        acknowledged={false}
        onAcknowledgedChange={onChange}
      />,
    );
    expect(screen.getByText(/2 tenant\(s\) seriam afetados/)).toBeInTheDocument();
    expect(screen.getByLabelText(/2 tenant\(s\)/)).toBeInTheDocument();
  });

  it('checking the acknowledgement fires onAcknowledgedChange(true)', async () => {
    const onChange = vi.fn();
    render(
      <ImpactPreviewPanel result={{ affected: TENANTS.slice(0, 1), affectedCount: 1 }} acknowledged={false} onAcknowledgedChange={onChange} />,
    );
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
