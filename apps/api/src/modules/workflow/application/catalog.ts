import { Inject, Injectable } from '@nestjs/common';
import { WorkflowGuards } from './guards';
import { buildT01ToT07 } from './t01-t07';
import { buildT08ToT12 } from './t08-t12';
import { buildT13ToT16 } from './t13-t16';
import { buildT17ToT23 } from './t17-t23';
import { TransitionNotFoundError } from '../domain/errors';
import { WORKFLOW_CATALOG_OPTIONS } from '../domain/ports';
import type { TransitionDeclaration } from './transition-types';

/**
 * The T01-T23 (+T11a/b/c) catalog — the single source of truth P8.03's
 * "Out of scope" note reserves this file for: no transition rule lives
 * scattered across a controller or a repository.
 */
export interface WorkflowCatalogOptions {
  maxScriptRevisions: number;
  ingestionRetryBudget: number;
  retentionDays: number;
}

@Injectable()
export class WorkflowCatalog {
  readonly transitions: ReadonlyArray<TransitionDeclaration<unknown>>;
  private readonly byId: ReadonlyMap<string, TransitionDeclaration<unknown>>;

  constructor(
    @Inject(WorkflowGuards) guards: WorkflowGuards,
    @Inject(WORKFLOW_CATALOG_OPTIONS) options: WorkflowCatalogOptions,
  ) {
    this.transitions = [
      ...buildT01ToT07({ maxScriptRevisions: options.maxScriptRevisions }),
      ...buildT08ToT12({ guards, ingestionRetryBudget: options.ingestionRetryBudget }),
      ...buildT13ToT16(),
      ...buildT17ToT23({ retentionDays: options.retentionDays }),
    ];
    this.byId = new Map(this.transitions.map((t) => [t.id, t]));
  }

  get<TInput>(id: string): TransitionDeclaration<TInput> {
    const declaration = this.byId.get(id);
    if (!declaration) throw new TransitionNotFoundError(id);
    return declaration as TransitionDeclaration<TInput>;
  }
}
