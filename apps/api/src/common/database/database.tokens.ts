/**
 * The DI token for the process-wide `VyraDatabase` handle (P3.02).
 *
 * `apps/api`'s single connection pool, constructed once in `startApi` from
 * `config.DATABASE_URL` (`packages/database`'s `createDatabase`, role
 * `vyra_app` — never the migrator, never a superuser: `database-schema.md`
 * §2). Every module that needs data access injects this token rather than
 * constructing its own pool, which is what `packages/database`'s own
 * `pool.ts` says is "the only sanctioned connection source."
 */
export const DATABASE = Symbol('DATABASE');
