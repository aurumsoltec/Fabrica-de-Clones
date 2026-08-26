/**
 * Review finding 1 — one validation authority.
 *
 * P1.04 AC-1 makes Zod the single schema authority and P1.08 AC-3 binds the
 * request pipeline to `packages/contracts` schemas. Those two only hold together
 * if a contracted input cannot be bound without naming its schema, and if no
 * second validation library can appear.
 *
 * This is a static check over `apps/api` so a regression fails `pnpm lint`'s
 * sibling stage rather than being noticed in review.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = process.cwd();
const API_SRC = join(ROOT, 'apps', 'api', 'src');

const sourceFiles = () =>
  readdirSync(API_SRC, { recursive: true })
    .filter((f) => typeof f === 'string' && f.endsWith('.ts'))
    .map((f) => ({ file: f, text: readFileSync(join(API_SRC, f), 'utf8') }));

describe('every contracted input is bound through a Zod contract decorator', () => {
  /**
   * A bare `@Body()` / `@Query()` / `@Param()` binds an input with no schema —
   * exactly the silent hole this rule closes. The `Contract*` decorators in
   * common/pipes/contract.ts take the schema as an argument, so a route cannot
   * accept input without naming the contract that governs it.
   */
  it('no route binds a bare @Body(), @Query() or @Param()', () => {
    const offenders = [];
    for (const { file, text } of sourceFiles()) {
      // The decorator definitions themselves are the sanctioned use site.
      if (file === 'common/pipes/contract.ts') continue;

      for (const decorator of ['Body', 'Query', 'Param']) {
        // `@Body()` or `@Body(SomethingWithoutAPipe)` — flag the empty form,
        // which is the one that silently skips validation.
        const bare = new RegExp(`@${decorator}\\(\\s*\\)`, 'g');
        if (bare.test(text)) offenders.push(`${file}: bare @${decorator}()`);
      }
    }
    expect(
      offenders,
      `bind these through ContractBody/ContractQuery/ContractParam:\n${offenders.join('\n')}`,
    ).toEqual([]);
  });

  it('the contract decorators route through ZodValidationPipe', () => {
    const contract = readFileSync(join(API_SRC, 'common', 'pipes', 'contract.ts'), 'utf8');
    for (const decorator of ['ContractBody', 'ContractQuery', 'ContractParam']) {
      expect(contract).toContain(decorator);
    }
    expect(contract).toContain('new ZodValidationPipe(schema)');
  });

  it('the rule is not vacuous — it detects a bare binding', () => {
    const offending = `@Post()\ncreate(@Body() body: unknown) {}`;
    expect(/@Body\(\s*\)/.test(offending)).toBe(true);
    const compliant = `@Post()\ncreate(@ContractBody(schema) body: X) {}`;
    expect(/@Body\(\s*\)/.test(compliant)).toBe(false);
  });
});

describe('no second validation authority can appear', () => {
  it('apps/api declares no parallel validation library', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'apps/api/package.json'), 'utf8'));
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const parallel of [
      'class-validator',
      'class-transformer',
      'joi',
      'yup',
      'ajv',
      '@nestjs/mapped-types',
      'superstruct',
      'io-ts',
      'valibot',
    ]) {
      expect(Object.keys(declared), `${parallel} is a second validation authority`).not.toContain(
        parallel,
      );
    }
  });

  it('no source file imports a parallel validation library', () => {
    for (const { file, text } of sourceFiles()) {
      expect(text, `${file} imports class-validator`).not.toMatch(/from\s+'class-(validator|transformer)'/);
      expect(text, `${file} imports joi/yup/ajv`).not.toMatch(/from\s+'(joi|yup|ajv)'/);
    }
  });

  it('no global ValidationPipe is registered with a single schema for every route', () => {
    // NestJS global pipes receive one schema for all routes; each route has its
    // own contract, so a global schema would either be wrong or be a no-op.
    const main = readFileSync(join(API_SRC, 'main.ts'), 'utf8');
    expect(main).not.toMatch(/useGlobalPipes\s*\(\s*new\s+ZodValidationPipe/);
    expect(main).not.toMatch(/useGlobalPipes\s*\(\s*new\s+ValidationPipe/);
  });

  it('schemas come from packages/contracts, not from ad-hoc definitions in routes', () => {
    // A controller may compose contracts primitives, but the contracts package
    // must be the source of the primitives it composes.
    const controllers = sourceFiles().filter(({ file }) => file.endsWith('.controller.ts'));
    expect(controllers.length).toBeGreaterThan(0);
    for (const { file, text } of controllers) {
      if (!/@Contract(Body|Query|Param)\(/.test(text)) continue;
      expect(text, `${file} binds inputs without importing @vyra/contracts`).toMatch(
        /from\s+'@vyra\/contracts'/,
      );
    }
  });
});
