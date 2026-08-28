import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import type { AvatarProvider } from '@vyra/providers';
import { DATABASE } from '../../common/database/database.tokens';
import { DigitalTwinService } from './application/digital-twin.service';
import { AVATAR_PROVIDER, DIGITAL_TWIN_UNIT_OF_WORK } from './domain/ports';
import { DigitalTwinController } from './infrastructure/digital-twin.controller';
import { PgDigitalTwinUnitOfWork } from './infrastructure/digital-twin-unit-of-work';

export interface DigitalTwinModuleOptions {
  database: VyraDatabase;
  avatarProvider: AvatarProvider;
}

/**
 * `digital-twin` — module 5 of `architecture.md` §4: "Twin lifecycle,
 * provider binding." Module invariant: a revoked twin can never start a
 * generation (P5.04).
 */
@Module({})
export class DigitalTwinModule {
  static register(options: DigitalTwinModuleOptions): DynamicModule {
    return {
      module: DigitalTwinModule,
      controllers: [DigitalTwinController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: AVATAR_PROVIDER, useValue: options.avatarProvider },
        { provide: DIGITAL_TWIN_UNIT_OF_WORK, useClass: PgDigitalTwinUnitOfWork },
        DigitalTwinService,
      ],
      exports: [DigitalTwinService],
    };
  }
}
