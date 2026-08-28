import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  BalanceMeter, ConnectionRow, ErrorClassBreakdown, ProviderCard, TokenDisplayError,
  assertNoTokenValue, type ProviderSnapshot, type SocialConnectionRow,
} from '../src/index';

/** P23.08 — provider health, balance and integration experience. */

const SNAPSHOT: ProviderSnapshot = {
  provider: 'heygen', providerMode: 'mock', status: 'mock', observedAt: '2026-01-01T00:00:00Z',
  balanceMicros: '5000000', balanceCurrency: 'USD', balanceReason: null, capabilityNote: 'mock mode',
};

describe('AC-1 — provider state is honest, never a fabricated "healthy"', () => {
  it('a mock/unknown status renders the disclosed note, not a StatusChip lie', () => {
    render(<ProviderCard snapshot={SNAPSHOT} />);
    expect(screen.getByText(/Status real: mock/)).toBeInTheDocument();
  });

  it('the breaker state renders absent-by-design (no Control route exposes P4.03)', () => {
    render(<ProviderCard snapshot={SNAPSHOT} />);
    expect(screen.getByText('Estado do circuit breaker indisponível')).toBeInTheDocument();
  });
});

describe('AC-2 — balance meter states the last successful sync, never a synchronous fetch', () => {
  it('a known balance renders the amount and last-sync time', () => {
    render(<BalanceMeter snapshot={SNAPSHOT} />);
    expect(screen.getByText('5.00 USD')).toBeInTheDocument();
    expect(screen.getByText(/Última sincronização/)).toBeInTheDocument();
  });

  it('AC-3 — an unknown balance states the reason, never a fabricated zero', () => {
    render(<BalanceMeter snapshot={{ ...SNAPSHOT, balanceMicros: null, balanceReason: 'no balance field exposed' }} />);
    expect(screen.getByText(/Saldo desconhecido: no balance field exposed/)).toBeInTheDocument();
  });
});

describe('AC-4 — error classes come from the taxonomy, never raw vendor text', () => {
  it('renders absent-by-design (no Control route exposes P4.02)', () => {
    render(<ErrorClassBreakdown />);
    expect(screen.getByText('Nenhuma classificação de erro disponível')).toBeInTheDocument();
  });
});

describe('AC-5/AC-7 — the integration grid never renders a token value', () => {
  const CONNECTION: SocialConnectionRow = {
    id: 'conn-1', platform: 'instagram', status: 'expiring', tokenExpiresAt: '2026-02-01T00:00:00Z', healthCheckFailedReason: null,
  };

  it('a connected row states state and expiry only, with a reconnect action for expiring', () => {
    const { container } = render(
      <table>
        <tbody>
          <ConnectionRow connection={CONNECTION} onReconnect={() => {}} />
        </tbody>
      </table>,
    );
    expect(screen.getByRole('button', { name: 'Reconectar' })).toBeInTheDocument();
    expect(() => assertNoTokenValue(container)).not.toThrow();
  });

  it('a healthy connected row offers no reconnect action', () => {
    render(
      <table>
        <tbody>
          <ConnectionRow connection={{ ...CONNECTION, status: 'connected' }} onReconnect={() => {}} />
        </tbody>
      </table>,
    );
    expect(screen.queryByRole('button', { name: 'Reconectar' })).not.toBeInTheDocument();
  });
});

describe('EX-P23-03/FF-10 — the token-display assertion', () => {
  it('passes against real Control markup with no token', () => {
    const { container } = render(<ProviderCard snapshot={SNAPSHOT} />);
    expect(() => assertNoTokenValue(container)).not.toThrow();
  });

  it('(seeded) a Bearer-prefixed value turns the assertion red', () => {
    const { container } = render(<div>Authorization: Bearer abcdef1234567890</div>);
    expect(() => assertNoTokenValue(container)).toThrow(TokenDisplayError);
  });

  it('(seeded) a JWT-shaped string turns the assertion red', () => {
    // Synthetic, structurally JWT-shaped fixture — no real signing key or claims — seeded
    // deliberately to prove assertNoTokenValue's pattern match actually fires; not a credential.
    const syntheticJwtFixture = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'; // ff19:allow
    const { container } = render(<div>{syntheticJwtFixture}</div>);
    expect(() => assertNoTokenValue(container)).toThrow(TokenDisplayError);
  });

  it('(seeded) a known fixture token substring turns the assertion red, naming it', () => {
    const { container } = render(<div data-token="a-fake-social-token-abc123">connected</div>);
    expect(() => assertNoTokenValue(container, 'a-fake-social-token-abc123')).toThrow(/a-fake-social-token-abc123/);
  });
});
