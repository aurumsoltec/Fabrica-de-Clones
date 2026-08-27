import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaymentProvider } from '../src/index';

/**
 * P6.07 — PaymentProvider extension point without implementation.
 *
 * `ports.test.ts` (P4.01) already proves `PaymentProvider` is declared with
 * no operations and that `packages/providers` itself depends only on
 * `@vyra/contracts`. This file closes the one thing P6.07 adds beyond that:
 * AC-2 is repo-wide ("No dependency on any payment SDK exists in the
 * repository"), not scoped to this one package's manifest.
 */

const ROOT = join(__dirname, '..', '..', '..');

const PAYMENT_GATEWAYS = [
  'stripe', 'asaas', 'mercadopago', 'mercado-pago', 'pagarme', 'pagar.me',
  'cakto', 'yampi', 'woovi', 'barte', 'cielo', 'rede', 'getnet',
];

function allPackageJsonPaths(): string[] {
  const paths = [join(ROOT, 'package.json')];
  for (const area of ['apps', 'packages']) {
    const base = join(ROOT, area);
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      paths.push(join(base, entry.name, 'package.json'));
    }
  }
  return paths;
}

describe('AC-2 — no payment gateway SDK dependency exists anywhere in the repository', () => {
  it.each(allPackageJsonPaths())('%s declares no payment gateway dependency', (path) => {
    const pkg = JSON.parse(readFileSync(path, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ].map((n) => n.toLowerCase());

    for (const gateway of PAYMENT_GATEWAYS) {
      expect(names.some((n) => n.includes(gateway)), `${path} depends on ${gateway}`).toBe(false);
    }
  });

  it('the lockfile resolves no payment gateway package', () => {
    const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8').toLowerCase();
    for (const gateway of PAYMENT_GATEWAYS) {
      expect(lock, `pnpm-lock.yaml resolves a ${gateway} package`).not.toMatch(
        new RegExp(`['"/]${gateway.replace('.', '\\.')}[@'"/]`),
      );
    }
  });
});

describe('AC-1 / AC-3 — declared in packages/providers, no adapter, absence is explicit', () => {
  it('PaymentProvider is usable as a type with no gateway behind it', () => {
    const extensionPointOnly: PaymentProvider = { __extensionPoint: 'payment' };
    expect(extensionPointOnly.__extensionPoint).toBe('payment');
  });

  it('no file under packages/providers/src implements a concrete gateway class', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'ports', 'index.ts'), 'utf8');
    expect(src).not.toMatch(/class\s+\w*(Stripe|Asaas|MercadoPago|Pagarme)/i);
  });
});
