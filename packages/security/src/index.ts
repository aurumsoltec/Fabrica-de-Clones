// @vyra/security
// AuthN/AuthZ primitives, crypto, token envelope encryption.
// architecture.md §2.2 — may depend on: contracts.

export {
  ALL_ROLES,
  INTERNAL_ROLES,
  TENANT_ROLES,
  MFA_MANDATORY_ROLES,
  isInternalRole,
  isTenantRole,
  isRole,
  isMfaMandatory,
  type InternalRole,
  type TenantRole,
  type Role,
} from './roles';

export {
  authenticatedRoute,
  publicRoute,
  type ManifestRoute,
  type RouteAccess,
  type RouteGuardSpec,
} from './route-guard';

export {
  checkPasswordPolicy,
  isPasswordPolicyCompliant,
  type PasswordPolicy,
  type PasswordPolicyViolation,
} from './password-policy';

export {
  OWASP_MINIMUM_ARGON2_PARAMS,
  dummyHashFor,
  hashPassword,
  needsRehash,
  parseArgon2Params,
  verifyPassword,
  type Argon2Params,
} from './password-hash';

export {
  generateSessionToken,
  hashSessionToken,
  sessionTokensEqual,
  type SessionToken,
} from './session-token';

export {
  DEFAULT_TOTP_CONFIG,
  currentTotpCode,
  generateTotpSecret,
  randomEnrollmentId,
  stepIndexFor,
  totpProvisioningUri,
  verifyTotp,
  type TotpConfig,
  type TotpVerification,
} from './totp';

export {
  InvalidMfaKeyError,
  MfaSecretDecryptionError,
  decryptMfaSecret,
  encryptMfaSecret,
} from './mfa-cipher';

export {
  InvalidTokenKeyError,
  TokenDecryptionError,
  decryptSocialToken,
  encryptSocialToken,
} from './token-cipher';

export { UNSAFE_METHODS, csrfTokenFor, isUnsafeMethod, verifyCsrfToken } from './csrf';

export { createOAuthState, verifyOAuthState, type OAuthStatePayload } from './oauth-state';

export {
  FixedWindowRateLimiter,
  type RateLimitConfig,
  type RateLimitDecision,
} from './rate-limiter';

export {
  clearLockout,
  isLocked,
  recordFailedAttempt,
  type LockoutConfig,
  type LockoutDecision,
  type LockoutState,
} from './lockout';

export {
  HmacWebhookVerifier,
  MockWebhookVerifier,
  type HmacProviderConfig,
  type WebhookSignatureVerifier,
  type WebhookVerificationInput,
} from './webhook-verification';
