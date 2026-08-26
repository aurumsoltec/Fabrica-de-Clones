/**
 * @vyra/providers — provider ports, adapters, capability registry and error
 * taxonomy (architecture.md §2.2).
 *
 * Depends only on `packages/contracts`, enforced by FF-04. External systems are
 * reached only through this package (architecture.md §3).
 */
export type {
  AvatarProvider,
  EmailProvider,
  IntelligenceProvider,
  NotificationProvider,
  PaymentProvider,
  ProviderCapabilityRegistry,
  PublishingProvider,
  StorageProvider,
  VideoProvider,
  VoiceProvider,
} from './ports/index';
