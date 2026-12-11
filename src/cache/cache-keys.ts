import type { Department } from '../types/index.js';

export function claimsSummaryKey(department: Department): string {
  return `claims:summary:${department}`;
}
