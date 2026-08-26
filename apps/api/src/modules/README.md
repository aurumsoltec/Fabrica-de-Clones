# `apps/api/src/modules`

The **single** registration point for domain modules (`architecture.md` §4).

A domain module is registered in `AppModule` and **nowhere else**. That rule is
what keeps the §4.1 dependency boundaries meaningful after contact with a DI
framework: if modules could import one another's providers directly, the
`allowedDependencies` manifest would describe a graph that no longer matches the
one the container actually builds.

## Adding a module

1. Create `apps/api/src/modules/<name>/` with `domain/`, `application/` and
   `infrastructure/` (`architecture.md` §4.2).
2. Add `module.manifest.json` declaring `allowedDependencies` — FF-04 fails on a
   module without one.
3. Register it in `AppModule`'s `DOMAIN_MODULES` array.

Empty in wave 1 by design: `architecture.md` §4 lists 23 modules and each
arrives with the epic that owns it. `NG1` of epic P1 forbids shipping any of
them here.
