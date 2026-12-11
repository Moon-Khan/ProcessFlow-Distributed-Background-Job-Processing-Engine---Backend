import { CLAIM_STATUSES } from '../constants/claims.constants.js';
import { claimsSummaryKey } from '../cache/cache-keys.js';
import { AppDataSource } from '../db/data-source.js';
import { Claim } from '../db/entities/Claim.js';
import { config } from '../config.js';
import { redis } from '../cache/redis-client.js';
import type { ClaimStatus, ClaimSummary, Department, Pagination } from '../types/index.js';

// OFFSET pagination: simple, but deep pages get slower (Postgres still walks the skipped rows).
export function listClaims({ page, pageSize }: Pagination): Promise<Claim[]> {
  return AppDataSource.getRepository(Claim).find({
    order: { id: 'ASC' },
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
}

// Load each page of claims and its user relation in one joined query.
export function listClaimsWithUsers({ page, pageSize }: Pagination): Promise<Claim[]> {
  return AppDataSource.getRepository(Claim)
    .createQueryBuilder('claim')
    .leftJoinAndSelect('claim.user', 'user')
    .orderBy('claim.id', 'ASC')
    .skip((page - 1) * pageSize)
    .take(pageSize)
    .getMany();
}

interface ClaimSummaryRow {
  status: ClaimStatus;
  count: string;
  amount: number;
}

export async function summarizeClaims(department: Department): Promise<ClaimSummary> {
  const cacheKey = claimsSummaryKey(department);

  // Redis is an optimization. A cache outage or malformed value falls through to PostgreSQL.
  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) {
      try {
        return JSON.parse(cached) as ClaimSummary;
      } catch {
        // Treat invalid cached JSON as a miss and rebuild the value from PostgreSQL.
      }
    }
  } catch {
    // Treat Redis connection errors as cache misses so the endpoint remains available.
  }

  // DataSource.query uses the shared TypeORM/pg pool configured by DB_POOL_MAX.
  const rows = (await AppDataSource.query(
    `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount), 0)::float8 AS amount
     FROM claims
     WHERE department = $1
     GROUP BY status`,
    [department],
  )) as ClaimSummaryRow[];

  const byStatus = Object.fromEntries(
    CLAIM_STATUSES.map((status) => [status, { count: 0, amount: 0 }]),
  ) as ClaimSummary['byStatus'];

  for (const row of rows) {
    byStatus[row.status] = { count: Number(row.count), amount: row.amount };
  }

  const summary: ClaimSummary = {
    department,
    totalClaims: Object.values(byStatus).reduce((total, bucket) => total + bucket.count, 0),
    totalAmount: Object.values(byStatus).reduce((total, bucket) => total + bucket.amount, 0),
    byStatus,
  };

  try {
    await redis.set(cacheKey, JSON.stringify(summary), 'EX', config.cache.summaryTtlSeconds);
  } catch {
    // The database result is still valid when Redis cannot store the cache entry.
  }

  return summary;
}
