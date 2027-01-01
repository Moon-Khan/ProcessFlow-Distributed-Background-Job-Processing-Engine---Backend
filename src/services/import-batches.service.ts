import { type EntityManager, QueryFailedError } from 'typeorm';
import { AppDataSource } from '../db/data-source.js';
import { Claim } from '../db/entities/Claim.js';
import { ImportBatch } from '../db/entities/ImportBatch.js';
import type { BadRow, ImportCheckpoint, ImportRow, NewClaim } from '../types/index.js';

// Where a previous run of this job stopped, or zeros if this is the first run.
export async function loadCheckpoint(jobId: string): Promise<ImportCheckpoint> {
  const batches = AppDataSource.getRepository(ImportBatch);
  const last = await batches.findOne({ where: { jobId }, order: { firstRow: 'DESC' } });
  return {
    lastRow: last?.lastRow ?? 0,
    errorFileBytes: last?.errorFileBytes ?? 0,
    rowsSaved: (await batches.sum('rowsSaved', { jobId })) ?? 0,
    rowsFailed: (await batches.sum('rowsFailed', { jobId })) ?? 0,
  };
}

// Saves the claims and the import_batches record in one transaction, so they can't disagree after a crash.
// `writeErrors` runs before the commit and returns the new size of the error file.
// Returns how many rows were saved and how many were bad.
export async function saveBatch(
  batch: { jobId: string; firstRow: number; lastRow: number; valid: ImportRow[]; bad: BadRow[] },
  writeErrors: (bad: BadRow[]) => Promise<number>,
): Promise<{ saved: number; failed: number }> {
  const save = (insert: (manager: EntityManager) => Promise<BadRow[]>) =>
    AppDataSource.transaction(async (manager) => {
      const rejected = await insert(manager);
      const bad = [...batch.bad, ...rejected].sort((a, b) => a.rowNumber - b.rowNumber);
      const saved = batch.valid.length - rejected.length;
      const errorFileBytes = await writeErrors(bad);
      await manager.insert(ImportBatch, {
        jobId: batch.jobId,
        firstRow: batch.firstRow,
        lastRow: batch.lastRow,
        rowsSaved: saved,
        rowsFailed: bad.length,
        errorFileBytes,
      });
      return { saved, failed: bad.length };
    });

  try {
    return await save(async (manager) => {
      await insertClaims(manager, batch.valid.map((row) => row.claim));
      return [];
    });
  } catch (error) {
    if (!isBadDataError(error)) throw error; // database down, or another worker saved this batch: fail the job
    return save((manager) => insertOneByOne(manager, batch.valid));
  }
}

async function insertClaims(manager: EntityManager, claims: NewClaim[]): Promise<void> {
  if (claims.length === 0) return;
  // updateEntity(false): we don't need the generated ids back.
  await manager.createQueryBuilder().insert().into(Claim).values(claims).updateEntity(false).execute();
}

// Slow path, only for a batch Postgres rejected: finds the bad rows and saves the others.
async function insertOneByOne(manager: EntityManager, rows: ImportRow[]): Promise<BadRow[]> {
  const rejected: BadRow[] = [];
  for (const { rowNumber, record, claim } of rows) {
    try {
      // A nested transaction is a savepoint: one failed row doesn't cancel the rows before it.
      await manager.transaction((nested) => insertClaims(nested, [claim]));
    } catch (error) {
      if (!isBadDataError(error)) throw error;
      rejected.push({ rowNumber, record, reason: error.message });
    }
  }
  return rejected;
}

// Postgres error codes: class 22 = invalid value, 23502/23503/23514 = not-null, foreign key, check constraint.
function isBadDataError(error: unknown): error is QueryFailedError {
  if (!(error instanceof QueryFailedError)) return false;
  const code = String((error.driverError as { code?: unknown }).code ?? '');
  return code.startsWith('22') || ['23502', '23503', '23514'].includes(code);
}
