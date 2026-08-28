import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { DigitalIdentityService } from './application/digital-identity.service';
import { DIGITAL_IDENTITY_UNIT_OF_WORK } from './domain/ports';
import { PgDigitalIdentityUnitOfWork } from './infrastructure/digital-identity-unit-of-work';

export interface DigitalIdentityModuleOptions {
  database: VyraDatabase;
}

/**
 * `digital-identity` — module 4 of `architecture.md` §4: "Composite identity
 * + versions." No HTTP surface yet: no story in this epic requires one (the
 * Studio identity screens are P15.13), so `DigitalIdentityService` is
 * consumed directly by tests and will gain a controller when a later epic
 * needs one — the same "application logic before its UI" ordering P5.01 uses
 * for consent capture (P15.11).
 */
@Module({})
export class DigitalIdentityModule {
  static register(options: DigitalIdentityModuleOptions): DynamicModule {
    return {
      module: DigitalIdentityModule,
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: DIGITAL_IDENTITY_UNIT_OF_WORK, useClass: PgDigitalIdentityUnitOfWork },
        DigitalIdentityService,
      ],
      exports: [DigitalIdentityService],
    };
  }
}
