import 'server-only';
import { apiCall } from './api';
import type { PerformanceEntryRow } from './performance-shared';

/** P21.08 — `GET /performance` (`api-contracts.md` §3.5, `FF-16`: zero provider calls, snapshot-only). */
export async function fetchAllPerformanceEntries(cookieHeader: string): Promise<PerformanceEntryRow[]> {
  const result = await apiCall<{ data: PerformanceEntryRow[] }>('GET', '/performance', { cookieHeader });
  return result.body.data;
}
