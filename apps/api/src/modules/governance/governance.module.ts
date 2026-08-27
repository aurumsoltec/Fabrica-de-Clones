import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import type { AvatarProvider, VoiceProvider } from '@vyra/providers';
import { DATABASE } from '../../common/database/database.tokens';
import { DigitalIdentityModule } from '../digital-identity/digital-identity.module';
import { DigitalTwinModule } from '../digital-twin/digital-twin.module';
import { VoiceIdentityModule } from '../voice-identity/voice-identity.module';
import { ConsentService } from './application/consent.service';
import { GenerationConsentGuard } from './application/generation-consent-guard';
import { RevocationService } from './application/revocation.service';
import { GOVERNANCE_UNIT_OF_WORK } from './domain/ports';
import { ControlGovernanceController } from './infrastructure/control-governance.controller';
import { PgGovernanceUnitOfWork } from './infrastructure/governance-unit-of-work';
import { PortalGovernanceController } from './infrastructure/portal-governance.controller';
import { StudioGovernanceController } from './infrastructure/studio-governance.controller';

export interface GovernanceModuleOptions {
  database: VyraDatabase;
  avatarProvider: AvatarProvider;
  voiceProvider: VoiceProvider;
}

/**
 * `governance` — module 21 of `architecture.md` §4: "Consent, scope,
 * revocation." Module invariant: revocation propagates before it is
 * reported done (ADR-0024, P5.06).
 *
 * `digital-identity`, `digital-twin` and `voice-identity` are registered
 * **only here** (its declared `allowedDependencies`, module.manifest.json) —
 * not a second time anywhere else in `AppModule` — so each of those
 * modules' controllers is bound exactly once in the whole application graph.
 * This is what lets `governance` depend on their exported application
 * services for the FF-30 guard and the revocation cascade without any
 * cross-module `infrastructure/`/`domain/` import (architecture.md §4.1
 * rule 2) and without a duplicate-registration hazard.
 */
@Module({})
export class GovernanceModule {
  static register(options: GovernanceModuleOptions): DynamicModule {
    return {
      module: GovernanceModule,
      imports: [
        DigitalIdentityModule.register({ database: options.database }),
        DigitalTwinModule.register({ database: options.database, avatarProvider: options.avatarProvider }),
        VoiceIdentityModule.register({ database: options.database, voiceProvider: options.voiceProvider }),
      ],
      controllers: [StudioGovernanceController, ControlGovernanceController, PortalGovernanceController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: GOVERNANCE_UNIT_OF_WORK, useClass: PgGovernanceUnitOfWork },
        ConsentService,
        RevocationService,
        GenerationConsentGuard,
      ],
      exports: [ConsentService, RevocationService, GenerationConsentGuard],
    };
  }
}
