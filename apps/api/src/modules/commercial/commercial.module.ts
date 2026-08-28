import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { ControlCommercialController, PROVIDER_MODE } from './infrastructure/control-commercial.controller';
import { PortalCommercialController } from './infrastructure/portal-commercial.controller';

export interface CommercialModuleOptions {
  database: VyraDatabase;
  /** ADR-0036 (P15.18) — `provider_operational_snapshot`'s `status` signal. Defaults to 'mock'. */
  providerMode?: 'mock' | 'live';
}

/**
 * `commercial` — the HTTP surface `api-contracts.md` §3.5/§5 fixes over
 * module 16 `plans` and module 17 `subscription`'s already-built domain
 * layer. Both controllers are thin: every read/write delegates to
 * `packages/database/src/subscription/operations.ts` and
 * `src/usage/operations.ts`; no ledger, entitlement, or billing rule is
 * defined here.
 */
@Module({})
export class CommercialModule {
  static register(options: CommercialModuleOptions): DynamicModule {
    return {
      module: CommercialModule,
      controllers: [PortalCommercialController, ControlCommercialController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: PROVIDER_MODE, useValue: options.providerMode ?? 'mock' },
      ],
      exports: [],
    };
  }
}
