import { SetMetadata } from '@nestjs/common';
import type { RouteGuardSpec } from '@vyra/security';

/**
 * FF-17 (P3.07) — "every route declares a guard/authorization policy." This
 * decorator is the declaration point: `SessionGuard` reads it at runtime to
 * decide access, and the route manifest (`scripts/fitness/lib/route-manifest.mjs`)
 * reads it statically from source to prove every route carries one.
 *
 * There is no way to register an HTTP route in this module without also
 * calling `@Guard(...)` on the handler — a handler with none is denied at
 * runtime (`SessionGuard` fails closed on missing metadata) and fails FF-17
 * at build time, so the two enforcement points agree by construction.
 */
export const ROUTE_GUARD_KEY = 'vyra:routeGuard';

export const Guard = (spec: RouteGuardSpec): MethodDecorator & ClassDecorator =>
  SetMetadata(ROUTE_GUARD_KEY, spec);
