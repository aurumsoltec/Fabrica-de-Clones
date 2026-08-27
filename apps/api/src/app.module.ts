import {
  DynamicModule,
  MiddlewareConsumer,
  Module,
  NestModule,
  type Type,
} from '@nestjs/common';
import { CorrelationMiddleware } from './common/correlation/correlation.middleware';
import { HealthController } from './health/health.controller';
import { COMMIT_SHA } from './health/health.tokens';
import { GovernanceModule, type GovernanceModuleOptions } from './modules/governance/governance.module';
import { IdentityModule, type IdentityModuleOptions } from './modules/identity/identity.module';

/**
 * The root module (P1.08 AC-2).
 *
 * The module layout is declared and empty: one root module and one
 * per-domain-module registration point. A domain module is registered **here
 * and nowhere else** — see `src/modules/README.md`. Keeping registration in a
 * single array is what lets `architecture.md` §4.1 boundaries survive contact
 * with the DI container: a module that could be pulled in from anywhere would
 * make the `allowedDependencies` manifest describe a graph the container does
 * not actually build.
 */

/**
 * Domain modules that need no runtime options, in registration order.
 *
 * Empty from wave 1. `architecture.md` §4 lists 23 modules; each arrives with
 * the epic that owns it, and epic P1 NG1 forbids shipping any of them here
 * ahead of its epic.
 */
export const DOMAIN_MODULES: Array<Type<unknown> | DynamicModule> = [];

export interface AppModuleOptions {
  /** cicd.md §3 — surfaced by the health route. */
  commitSha: string;
  /**
   * `identity` (module 1, P3) needs a live `VyraDatabase` and resolved
   * secrets, so it cannot sit in the static `DOMAIN_MODULES` array the way a
   * options-free module can — those are constructed once at import time, and
   * a database connection is a per-process runtime value. `startApi` always
   * supplies this; it is optional only so pre-P3 fixture suites
   * (`pipeline.test.ts`, `validation-pipeline.test.ts`) that build `AppModule`
   * directly, with no database, keep working unchanged.
   */
  identity?: IdentityModuleOptions;
  /**
   * `governance` (module 21, P5) needs the same live `VyraDatabase` plus
   * `AvatarProvider`/`VoiceProvider` instances — mocks in every environment
   * until P11 ships a real HeyGen/ElevenLabs adapter (GATE-HG02, GATE-EL01).
   */
  governance?: GovernanceModuleOptions;
}

@Module({})
export class AppModule implements NestModule {
  static register(options: AppModuleOptions): DynamicModule {
    const identityModule = options.identity ? IdentityModule.register(options.identity) : null;
    const governanceModule = options.governance ? GovernanceModule.register(options.governance) : null;

    return {
      module: AppModule,
      imports: [
        ...DOMAIN_MODULES,
        ...(identityModule ? [identityModule] : []),
        ...(governanceModule ? [governanceModule] : []),
      ],
      controllers: [HealthController],
      providers: [{ provide: COMMIT_SHA, useValue: options.commitSha }],
    };
  }

  /**
   * The global request pipeline (AC-3). Correlation runs for every route,
   * including ones that will be added by later epics, because it is bound to
   * `*` rather than to a controller.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware).forRoutes('*');
  }
}
