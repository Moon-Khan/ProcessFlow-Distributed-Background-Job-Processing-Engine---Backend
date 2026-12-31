import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parse } from 'csv-parse/sync';
import { config } from '../config.js';
import { CLAIM_STATUSES, DEPARTMENTS } from '../constants/claims.constants.js';
import { IMPORT_COLUMNS, IMPORT_LOG_EVERY_ROWS } from '../constants/imports.constants.js';
import { AppDataSource } from '../db/data-source.js';
import { Claim } from '../db/entities/Claim.js';
import type { ClaimCsvRow, ClaimStatus, Department, ImportResult, NewClaim } from '../types/index.js';
import { bytesToMb, elapsedMs } from '../utils/index.js';

// Runs in the API: copies the request body to disk chunk by chunk, so the API's memory stays flat.
export async function saveUpload(body: Readable, jobId: string): Promise<{ filePath: string; bytes: number }> {
  await mkdir(config.uploadsDir, { recursive: true });
  const filePath = path.posix.join(config.uploadsDir, `${jobId}.csv`);
  const file = createWriteStream(filePath);
  try {
    await pipeline(body, file);
  } catch (error) {
    await deleteUpload(filePath); // client disconnected or disk error: don't keep half a file
    throw error;
  }
  return { filePath, bytes: file.bytesWritten };
}

export async function deleteUpload(filePath: string): Promise<void> {
  await rm(filePath, { force: true });
}

// Runs in the import worker. NAIVE ON PURPOSE (Phase 5 "before" version):
//  1. the whole file is loaded into memory,
//  2. every parsed row is in memory at the same time,
//  3. rows are saved one by one,
//  4. the first bad row stops the import, and the rows before it stay in the DB.
export async function importClaims(filePath: string): Promise<ImportResult> {
  const started = performance.now();

  const content = await readFile(filePath);
  const rows: ClaimCsvRow[] = parse(content, { columns: true, skip_empty_lines: true, trim: true, bom: true });
  const parseMs = elapsedMs(started);
  console.log(`Parsed ${rows.length} rows in ${parseMs} ms, RSS ${bytesToMb(process.memoryUsage().rss)} MB`);

  const claims = AppDataSource.getRepository(Claim);
  const saveStarted = performance.now();
  let saved = 0;

  for (const row of rows) {
    try {
      await claims.save(toClaim(row));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Row ${saved + 1}: ${reason} (${saved} rows were already saved)`, { cause: error });
    }
    saved += 1;

    if (saved % IMPORT_LOG_EVERY_ROWS === 0) {
      const rowsPerSec = Math.round(saved / (elapsedMs(saveStarted) / 1000));
      console.log(`${saved}/${rows.length} rows, ${rowsPerSec} rows/s, RSS ${bytesToMb(process.memoryUsage().rss)} MB`);
    }
  }

  const totalMs = elapsedMs(started);
  return {
    rowsSaved: saved,
    rowsPerSec: Math.round(saved / (totalMs / 1000)),
    // Highest memory use since the worker started, so restart the worker before each measurement.
    peakRssMb: bytesToMb(process.resourceUsage().maxRSS * 1024),
    timingsMs: { parse: parseMs, save: elapsedMs(saveStarted), total: totalMs },
  };
}

// Turns one CSV row into a claim, or throws saying what is wrong with it.
function toClaim(row: ClaimCsvRow): NewClaim {
  for (const column of IMPORT_COLUMNS) {
    if (!row[column]) throw new Error(`${column} is missing`);
  }

  const userId = Number(row.user_id);
  const amount = Number(row.amount);
  const createdAt = new Date(row.created_at);

  if (!Number.isInteger(userId) || userId < 1) throw new Error(`invalid user_id "${row.user_id}"`);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`invalid amount "${row.amount}"`);
  if (!CLAIM_STATUSES.includes(row.status as ClaimStatus)) throw new Error(`invalid status "${row.status}"`);
  if (!DEPARTMENTS.includes(row.department as Department)) throw new Error(`invalid department "${row.department}"`);
  if (Number.isNaN(createdAt.getTime())) throw new Error(`invalid created_at "${row.created_at}"`);

  return { userId, amount, status: row.status as ClaimStatus, department: row.department as Department, createdAt };
}
