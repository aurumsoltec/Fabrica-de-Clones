/**
 * @vyra/providers — provider ports, adapters, capability registry and error
 * taxonomy (architecture.md §2.2).
 *
 * Depends only on `packages/contracts`, enforced by FF-04. External systems are
 * reached only through this package (architecture.md §3).
 */
export {
  DEFAULT_HTTP_RULES,
  ProviderError,
  isProviderError,
  normaliseProviderError,
  type ErrorMappingRule,
  type NormalisationInput,
} from './errors';

export {
  DEFAULT_PROVIDER_LIMITS,
  backoffDelayMs,
  circuitBreakerPolicySchema,
  jitteredDelayMs,
  providerLimitsSchema,
  resolveLimits,
  retryPolicySchema,
  type CircuitBreakerPolicy,
  type ProviderLimits,
  type ProviderLimitsMap,
  type RetryPolicy,
} from './limits';

export {
  BREAKER_STATES,
  CircuitBreaker,
  circuitOpenError,
  executeWithResilience,
  type BreakerSnapshot,
  type BreakerState,
  type ExecuteOptions,
} from './resilience';

export {
  CAPABILITY_UNSUPPORTED_REASON,
  InMemoryCapabilityRegistry,
  type CapabilityRegistryOptions,
  type CapabilityResolver,
} from './capability-registry';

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
