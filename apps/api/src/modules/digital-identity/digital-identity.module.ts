import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import { DATABASE } from '../../common/database/database.tokens';
import { DigitalIdentityService } from './application/digital-identity.service';
import { DIGITAL_IDENTITY_UNIT_OF_WORK } from './domain/ports';
import { PgDigitalIdentityUnitOfWork } from './infrastructure/digital-identity-unit-of-work';
import { StudioIdentityVersionsController } from './infrastructure/studio-identity-versions.controller';

export interface DigitalIdentityModuleOptions {
  database: VyraDatabase;
}

/**
 * `digital-identity` — module 4 of `architecture.md` §4: "Composite identity
 * + versions." ADR-0037 (P22.09 AC-4) gives it its first HTTP surface — the
 * twin/voice screens' identity version timeline — the same "application
 * logic before its UI" ordering P5.01 used for consent capture (P15.11),
 * now caught up.
 */
@Module({})
export class DigitalIdentityModule {
  static register(options: DigitalIdentityModuleOptions): DynamicModule {
    return {
      module: DigitalIdentityModule,
      controllers: [StudioIdentityVersionsController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: DIGITAL_IDENTITY_UNIT_OF_WORK, useClass: PgDigitalIdentityUnitOfWork },
        DigitalIdentityService,
      ],
      exports: [DigitalIdentityService],
    };
  }
}
