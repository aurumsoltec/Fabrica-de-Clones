import {
  DynamicModule,
  MiddlewareConsumer,
  Module,
  NestModule,
  type Type,
} from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { MockWebhookVerifier, type WebhookSignatureVerifier } from '@vyra/security';
import { CorrelationMiddleware } from './common/correlation/correlation.middleware';
import { ApiMetricsMiddleware } from './common/metrics/api-metrics.middleware';
import { MetricsModule } from './common/metrics/metrics.module';
import { HealthController } from './health/health.controller';
import { COMMIT_SHA } from './health/health.tokens';
import { GovernanceModule, type GovernanceModuleOptions } from './modules/governance/governance.module';
import { IdentityModule, type IdentityModuleOptions } from './modules/identity/identity.module';
import { ContentModule, type ContentModuleOptions } from './modules/content/content.module';
import { CalendarModule, type CalendarModuleOptions } from './modules/calendar/calendar.module';
import { CommercialModule, type CommercialModuleOptions } from './modules/commercial/commercial.module';
import { KnowledgeModule, type KnowledgeModuleOptions } from './modules/knowledge/knowledge.module';
import { SocialConnectionsModule, type SocialConnectionsModuleOptions } from './modules/social-connections/social-connections.module';
import { PerformanceModule, type PerformanceModuleOptions } from './modules/performance/performance.module';
import { NotificationsModule, type NotificationsModuleOptions } from './modules/notifications/notifications.module';
import { WorkflowModule, type WorkflowModuleOptions } from './modules/workflow/workflow.module';
import { WebhooksModule } from './webhooks/webhooks.module';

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
   * P16.01 / P17.12 AC-2 — the environment's CloudWatch metric namespace.
   * Optional so the pre-P3 fixture suites (`pipeline.test.ts`,
   * `validation-pipeline.test.ts`) that build `AppModule` directly, with no
   * config load, keep working unchanged — same reasoning `identity` etc.
   * already use for their own options.
   */
  metricNamespace?: string;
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
  /**
   * `content` (module 8, P8.01) needs the same live `VyraDatabase`.
   */
  content?: ContentModuleOptions;
  /**
   * `calendar` (module 13, P13.01) needs the same live `VyraDatabase`.
   */
  calendar?: CalendarModuleOptions;
  /**
   * `social-connections` (module 14, P13.02) needs the same live
   * `VyraDatabase` plus a `SocialOAuthTransport` and its resolved secrets.
   */
  socialConnections?: SocialConnectionsModuleOptions;
  /**
   * `performance` (module 15, P14.06) needs the same live `VyraDatabase`.
   */
  performance?: PerformanceModuleOptions;
  /**
   * `notifications` (module 20, P16.06) needs the same live `VyraDatabase`.
   */
  notifications?: NotificationsModuleOptions;
  /**
   * `commercial` (modules 16/17, P15 gap closure) needs the same live
   * `VyraDatabase` — the HTTP surface over subscription/plan/usage/
   * provider-cost, `api-contracts.md` §3.5/§5.
   */
  commercial?: CommercialModuleOptions;
  /**
   * `knowledge` (module 9, P15 gap closure) needs the same live
   * `VyraDatabase` plus a `StorageProvider` — mock until P11's live adapter
   * lands (same NG1 note as `workflow`'s own signed-URL wiring).
   */
  knowledge?: KnowledgeModuleOptions;
  /**
   * `workflow` (module 10, P8.03) needs `governance` present too — G-1/G-3
   * (`WorkflowGuards`) inject `GenerationConsentGuard`/`DigitalTwinService`/
   * `VoiceCloneService`, all of which only exist once `governanceModule` is
   * built. `catalog` is required within it (no default retention/revision-
   * limit/ingestion-budget literal — FF-13).
   */
  workflow?: Omit<WorkflowModuleOptions, 'database' | 'governanceModule'>;
  /**
   * The webhook intake's connection (P7.06). Required: unlike `commitSha`,
   * there is no meaningful default — a process that cannot reach the
   * database should fail to boot, not boot with a route that will fail on
   * first use.
   */
  database: VyraDatabase;
  /**
   * Defaults to `MockWebhookVerifier`: no vendor's signature scheme is
   * confirmed (GATE-HG04), so nothing here can default to a real one. A
   * provider-specific adapter (P11/P13) supplies its own once GATE-HG04
   * resolves.
   */
  webhookVerifier?: WebhookSignatureVerifier;
}

@Module({})
export class AppModule implements NestModule {
  static register(options: AppModuleOptions): DynamicModule {
    const identityModule = options.identity ? IdentityModule.register(options.identity) : null;
    const governanceModule = options.governance ? GovernanceModule.register(options.governance) : null;
    const contentModule = options.content ? ContentModule.register(options.content) : null;
    const calendarModule = options.calendar ? CalendarModule.register(options.calendar) : null;
    const socialConnectionsModule = options.socialConnections
      ? SocialConnectionsModule.register(options.socialConnections)
      : null;
    const performanceModule = options.performance ? PerformanceModule.register(options.performance) : null;
    const notificationsModule = options.notifications ? NotificationsModule.register(options.notifications) : null;
    const commercialModule = options.commercial ? CommercialModule.register(options.commercial) : null;
    const knowledgeModule = options.knowledge ? KnowledgeModule.register(options.knowledge) : null;
    // `workflow` reuses the *same* `governanceModule` instance passed into
    // `imports` below — see `WorkflowModuleOptions.governanceModule`'s doc
    // comment for why a second `GovernanceModule.register(...)` call would
    // double-bind governance's own controllers.
    const workflowModule =
      options.workflow && governanceModule
        ? WorkflowModule.register({ ...options.workflow, database: options.database, governanceModule })
        : null;

    return {
      module: AppModule,
      imports: [
        MetricsModule.register(options.metricNamespace ?? 'Vyra/Development'),
        ...DOMAIN_MODULES,
        ...(identityModule ? [identityModule] : []),
        ...(governanceModule ? [governanceModule] : []),
        ...(contentModule ? [contentModule] : []),
        ...(calendarModule ? [calendarModule] : []),
        ...(socialConnectionsModule ? [socialConnectionsModule] : []),
        ...(performanceModule ? [performanceModule] : []),
        ...(notificationsModule ? [notificationsModule] : []),
        ...(commercialModule ? [commercialModule] : []),
        ...(knowledgeModule ? [knowledgeModule] : []),
        ...(workflowModule ? [workflowModule] : []),
        // Platform infrastructure, not a domain module — see WebhooksModule's
        // own doc comment.
        WebhooksModule.register({
          database: options.database,
          webhookVerifier: options.webhookVerifier ?? new MockWebhookVerifier(),
        }),
      ],
      controllers: [HealthController],
      providers: [{ provide: COMMIT_SHA, useValue: options.commitSha }],
    };
  }

  /**
   * The global request pipeline (AC-3). Correlation runs for every route,
   * including ones that will be added by later epics, because it is bound to
   * `*` rather than to a controller. Metrics run second so `api.request.*`
   * (P16.01) is emitted from inside the same correlation context.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, ApiMetricsMiddleware).forRoutes('*');
  }
}
