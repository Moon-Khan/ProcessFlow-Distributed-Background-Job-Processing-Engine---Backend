import { Client } from 'pg';
import { CLAIM_STATUSES } from '../constants/claims.constants.js';
import { config } from '../config.js';
import { AppDataSource } from '../db/data-source.js';
import { Claim } from '../db/entities/Claim.js';
import { User } from '../db/entities/User.js';
import type { ClaimStatus, ClaimSummary, Department, Pagination } from '../types/index.js';

// OFFSET pagination: simple, but deep pages get slower (Postgres still walks the skipped rows).
export function listClaims({ page, pageSize }: Pagination): Promise<Claim[]> {
  return AppDataSource.getRepository(Claim).find({
    order: { id: 'ASC' },
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
}

// Intentionally demonstrates the N+1 pattern for Phase 2: one claims query,
// then one user query per claim. Keep the lookup sequential so query logging
// makes the pattern easy to observe under load.
export async function listClaimsWithUsers({ page, pageSize }: Pagination) {
  const claims = await listClaims({ page, pageSize });
  const userRepository = AppDataSource.getRepository(User);
  const items = [];

  for (const claim of claims) {
    const user = await userRepository.findOneBy({ id: claim.userId });
    items.push({ ...claim, user });
  }

  return items;
}

interface ClaimSummaryRow {
  status: ClaimStatus;
  count: string;
  amount: number;
}

export async function summarizeClaims(department: Department): Promise<ClaimSummary> {
  const client = new Client({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.name,
  });
  let connected = false;

  try {
    await client.connect();
    connected = true;

    const { rows } = await client.query<ClaimSummaryRow>(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount), 0)::float8 AS amount
       FROM claims
       WHERE department = $1
       GROUP BY status`,
      [department],
    );

    const byStatus = Object.fromEntries(
      CLAIM_STATUSES.map((status) => [status, { count: 0, amount: 0 }]),
    ) as ClaimSummary['byStatus'];

    for (const row of rows) {
      byStatus[row.status] = { count: Number(row.count), amount: row.amount };
    }

    return {
      department,
      totalClaims: Object.values(byStatus).reduce((total, bucket) => total + bucket.count, 0),
      totalAmount: Object.values(byStatus).reduce((total, bucket) => total + bucket.amount, 0),
      byStatus,
    };
  } finally {
    if (connected) await client.end();
  }
}
