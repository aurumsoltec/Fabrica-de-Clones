/** Type declarations for the token lint, consumed by packages/ui tests. */
export type TokenRule =
  | 'raw-colour'
  | 'primitive-token-reference'
  | 'off-scale-length'
  | 'accent-budget'
  | 'animated-property'
  | 'duration-too-long'
  | 'unsanctioned-infinite-animation'
  | 'shadow-on-flat-content'
  | 'unsanctioned-blur'
  | 'blur-too-strong'
  | 'raw-media-query'
  | 'border-weight'
  | 'literal-user-string';

export interface TokenViolation {
  rule: TokenRule;
  file: string;
  line: number;
  value: string;
  message: string;
}
export declare const TOKEN_SOURCE_PATHS: string[];
export declare const FORBIDDEN_ANIMATED_PROPERTIES: string[];
export declare const FLAT_COMPONENT_HINTS: string[];
export declare const SANCTIONED_BLUR_FILES: string[];
export declare const BLUR_MAX_PX: number;
export declare const MAX_DURATION_MS: number;
export declare function isTokenSource(rel: string): boolean;
export declare function primitiveTokenNames(root: string): string[];
export declare function spacingScalePx(root: string): number[];
export declare function analyzeTokens(root: string, areas?: string[]): TokenViolation[];
