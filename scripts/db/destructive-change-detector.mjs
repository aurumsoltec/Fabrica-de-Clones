/**
 * Destructive-change detector (P2.02 AC-3, `migrations.md` §3).
 *
 * "CI's destructive-change detector flags `DROP`, narrowing `ALTER ... TYPE`,
 *  and `SET NOT NULL` without a default, and requires an explicit annotation
 *  naming the expand/contract step being executed (brief §39: no automatic
 *  destructive migration)."
 *
 * The detector never rewrites a migration and never decides that a change is
 * safe. It blocks, and a human names the expand/contract step in an annotation.
 *
 * ASM-P2-01: the blocking list is drawn from `migrations.md`. Additions require
 * review rather than a silent edit, which is why the list lives here as data
 * with a doc reference per rule.
 */

/** The annotation that unblocks a flagged statement. */
export const EXPAND_CONTRACT_ANNOTATION = /--\s*vyra:expand-contract\s+step=(expand|backfill|dual|verify|contract)\b/i;

/** Steps of `migrations.md` §3, in order. */
export const EXPAND_CONTRACT_STEPS = ['expand', 'backfill', 'dual', 'verify', 'contract'];

export const DESTRUCTIVE_RULES = [
  {
    id: 'drop-table',
    doc: 'migrations.md §3',
    pattern: /\bDROP\s+TABLE\b/i,
    message: 'DROP TABLE is destructive',
  },
  {
    id: 'drop-column',
    doc: 'migrations.md §3',
    pattern: /\bALTER\s+TABLE\b[\s\S]*?\bDROP\s+COLUMN\b/i,
    message: 'DROP COLUMN is destructive',
  },
  {
    id: 'drop-constraint',
    doc: 'migrations.md §3',
    pattern: /\bDROP\s+CONSTRAINT\b/i,
    message: 'DROP CONSTRAINT removes an invariant',
  },
  {
    id: 'drop-schema',
    doc: 'migrations.md §3',
    pattern: /\bDROP\s+(SCHEMA|DATABASE|TYPE|INDEX)\b/i,
    message: 'DROP of a schema-level object is destructive',
  },
  {
    id: 'alter-type',
    doc: 'migrations.md §3',
    pattern: /\bALTER\s+(COLUMN\s+\w+\s+)?(SET\s+DATA\s+)?TYPE\b/i,
    message: 'ALTER ... TYPE may narrow a column and lose data',
  },
  {
    id: 'set-not-null-without-default',
    doc: 'migrations.md §3',
    pattern: /\bSET\s+NOT\s+NULL\b/i,
    message: 'SET NOT NULL without a default fails on existing rows',
    /** Only destructive when the same statement sets no default. */
    unlessSameStatement: /\bSET\s+DEFAULT\b/i,
  },
  {
    id: 'truncate',
    doc: 'migrations.md §1',
    pattern: /\bTRUNCATE\b/i,
    message: 'TRUNCATE destroys data',
  },
];

/** Strip comments so a commented-out DROP is not flagged — but keep annotations. */
function statementsOf(sql) {
  const withoutBlockComments = sql.replace(/\/\*[\s\S]*?\*\//g, '');
  // Split on semicolons at end of line; good enough for reviewed, plain-SQL
  // migrations, which is what ADR-0008 mandates.
  return withoutBlockComments
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Remove line comments from a statement for pattern matching. */
const codeOf = (statement) => statement.replace(/--.*$/gm, '');

/**
 * Analyse one migration's SQL.
 * @returns {{rule:string, doc:string, message:string, statement:string, annotated:boolean}[]}
 */
export function analyzeMigrationSql(sql) {
  const findings = [];

  for (const statement of statementsOf(sql)) {
    const code = codeOf(statement);
    const annotated = EXPAND_CONTRACT_ANNOTATION.test(statement);

    for (const rule of DESTRUCTIVE_RULES) {
      if (!rule.pattern.test(code)) continue;
      if (rule.unlessSameStatement && rule.unlessSameStatement.test(code)) continue;

      findings.push({
        rule: rule.id,
        doc: rule.doc,
        message: rule.message,
        // Only the first line, so a build log never carries a whole migration.
        statement: code.trim().split('\n')[0].slice(0, 100),
        annotated,
      });
    }
  }

  return findings;
}

/**
 * A migration is blocked when it contains a destructive change that is not
 * annotated with the expand/contract step being executed.
 */
export function blockingFindings(sql) {
  return analyzeMigrationSql(sql).filter((f) => !f.annotated);
}
