import { Controller, Get, Inject } from '@nestjs/common';
import { API_BASE_PATH } from '@vyra/contracts';
import { publicRoute } from '@vyra/security';
import { Guard } from '../common/guards/route-guard.decorator';
import { healthResponseSchema, type HealthResponse } from './health.contract';
import { COMMIT_SHA } from './health.tokens';

/**
 * The only route `apps/api` ships in wave 1 (P1.08 AC-4).
 *
 * `cicd.md` §3: "The running SHA is exposed on a health endpoint so a deployed
 * artifact is always traceable to a commit."
 *
 * It performs no database, queue or provider call — there is nothing to call
 * yet, and a health route that depends on downstream systems reports the
 * downstream, not the process.
 *
 * `@Guard(publicRoute())` (P3.07): `SessionGuard` is bound globally once the
 * `identity` module is registered, and denies any route with no declared
 * guard — a liveness check is deliberately, explicitly public.
 */
@Controller(`${API_BASE_PATH}/health`)
export class HealthController {
  constructor(@Inject(COMMIT_SHA) private readonly commitSha: string) {}

  @Get()
  @Guard(publicRoute('Liveness check; no session exists yet to gate it.'))
  read(): HealthResponse {
    return healthResponseSchema.parse({
      status: 'ok',
      commitSha: this.commitSha,
    });
  }
}
