import { DynamicModule, Module } from '@nestjs/common';
import type { VyraDatabase } from '@vyra/database';
import type { VoiceProvider } from '@vyra/providers';
import { DATABASE } from '../../common/database/database.tokens';
import { VoiceCloneService } from './application/voice-clone.service';
import { VOICE_CLONE_UNIT_OF_WORK, VOICE_PROVIDER } from './domain/ports';
import { VoiceCloneController } from './infrastructure/voice-clone.controller';
import { PgVoiceCloneUnitOfWork } from './infrastructure/voice-clone-unit-of-work';

export interface VoiceIdentityModuleOptions {
  database: VyraDatabase;
  voiceProvider: VoiceProvider;
}

/**
 * `voice-identity` — module 6 of `architecture.md` §4: "Voice clones,
 * verification state." Module invariant: a voice clone requires recorded
 * owner consent (P5.05). FF-12 (P5.08): no mechanism bypasses provider
 * voice verification.
 */
@Module({})
export class VoiceIdentityModule {
  static register(options: VoiceIdentityModuleOptions): DynamicModule {
    return {
      module: VoiceIdentityModule,
      controllers: [VoiceCloneController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: VOICE_PROVIDER, useValue: options.voiceProvider },
        { provide: VOICE_CLONE_UNIT_OF_WORK, useClass: PgVoiceCloneUnitOfWork },
        VoiceCloneService,
      ],
      exports: [VoiceCloneService],
    };
  }
}
