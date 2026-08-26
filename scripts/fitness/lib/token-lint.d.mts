/** Type declarations for the token lint, consumed by packages/ui tests. */
export interface TokenViolation {
  rule: 'raw-colour' | 'primitive-token-reference' | 'off-scale-length' | 'accent-budget';
  file: string;
  line: number;
  value: string;
  message: string;
}
export declare const TOKEN_SOURCE_PATHS: string[];
export declare const SPACING_SCALE_PX: number[];
export declare function isTokenSource(rel: string): boolean;
export declare function primitiveTokenNames(root: string): string[];
export declare function analyzeTokens(root: string, areas?: string[]): TokenViolation[];
