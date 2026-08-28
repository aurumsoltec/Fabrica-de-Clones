import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import type { WebhookSignatureVerifier } from '@vyra/security';
import { WebhooksController } from './webhooks.controller';
import { VYRA_DATABASE, WEBHOOK_SIGNATURE_VERIFIER } from './webhooks.tokens';

/**
 * Webhook intake module (P7.06).
 *
 * Platform infrastructure, not one of `architecture.md` §4's 23 domain
 * modules — registered directly in `AppModule`, the same way `HealthModule`
 * would be, rather than through the `DOMAIN_MODULES` registry.
 */
export interface WebhooksModuleOptions {
  database: VyraDatabase;
  webhookVerifier: WebhookSignatureVerifier;
}

@Module({})
export class WebhooksModule {
  static register(options: WebhooksModuleOptions): DynamicModule {
    return {
      module: WebhooksModule,
      controllers: [WebhooksController],
      providers: [
        { provide: VYRA_DATABASE, useValue: options.database },
        { provide: WEBHOOK_SIGNATURE_VERIFIER, useValue: options.webhookVerifier },
      ],
    };
  }
}
