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
 *
 * `digital-twin`/`voice-identity` are re-exported *as modules* (P8.08) so
 * `workflow` — which needs `DigitalTwinService`/`VoiceCloneService` for G-3
 * and T08's voice-readiness check — can inject them by importing *this*
 * module's already-built instance (`AppModule` constructs
 * `GovernanceModule.register(...)` once and passes the same object to
 * `WorkflowModule`), rather than registering `digital-twin`/`voice-identity`
 * a second time itself. NestJS only lets a module re-export a provider it
 * imported by re-exporting the *module* that provides it — `exports:
 * [DigitalTwinService]` alone throws `UnknownExportException` at bootstrap
 * ("Nest cannot export a provider that is not part of the currently
 * processed module") — so the built module instances are named here rather
 * than inlined directly into `imports`.
 */
@Module({})
export class GovernanceModule {
  static register(options: GovernanceModuleOptions): DynamicModule {
    const digitalTwinModule = DigitalTwinModule.register({
      database: options.database,
      avatarProvider: options.avatarProvider,
    });
    const voiceIdentityModule = VoiceIdentityModule.register({
      database: options.database,
      voiceProvider: options.voiceProvider,
    });

    return {
      module: GovernanceModule,
      imports: [
        DigitalIdentityModule.register({ database: options.database }),
        digitalTwinModule,
        voiceIdentityModule,
      ],
      controllers: [StudioGovernanceController, ControlGovernanceController, PortalGovernanceController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: GOVERNANCE_UNIT_OF_WORK, useClass: PgGovernanceUnitOfWork },
        ConsentService,
        RevocationService,
        GenerationConsentGuard,
      ],
      exports: [ConsentService, RevocationService, GenerationConsentGuard, digitalTwinModule, voiceIdentityModule],
    };
  }
}
