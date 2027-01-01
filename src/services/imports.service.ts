import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, mkdir, rm, stat, truncate } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type CsvError, type InfoRecord, parse } from 'csv-parse';
import { config } from '../config.js';
import { CLAIM_STATUSES, DEPARTMENTS } from '../constants/claims.constants.js';
import {
  IMPORT_COLUMNS,
  IMPORT_LOG_EVERY_ROWS,
  MAX_CLAIM_AMOUNT,
  MAX_CSV_ROW_BYTES,
} from '../constants/imports.constants.js';
import { AppDataSource } from '../db/data-source.js';
import { User } from '../db/entities/User.js';
import type {
  BadRow,
  ClaimStatus,
  CsvRecord,
  Department,
  ImportProgress,
  ImportResult,
  ImportRow,
  NewClaim,
} from '../types/index.js';
import { bytesToMb, elapsedMs, toCsvLine } from '../utils/index.js';
import { loadCheckpoint, saveBatch } from './import-batches.service.js';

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

// Only exists if the import had bad rows.
export function errorFilePath(jobId: string): string {
  return path.posix.join(config.uploadsDir, `errors-${jobId}.csv`);
}

// Runs in the import worker. Reads the file as a stream and saves it in batches, so memory depends on the
// batch size and not on the file size. Bad rows go to the error file and the import carries on.
// Safe to run again after a crash: it continues after the last saved batch.
export async function importClaims(
  jobId: string,
  filePath: string,
  onProgress: (progress: ImportProgress) => Promise<void>,
): Promise<ImportResult> {
  const started = performance.now();
  const { size: fileBytes } = await stat(filePath);
  const userIds = await loadUserIds();

  const checkpoint = await loadCheckpoint(jobId);
  const resumedFromRow = checkpoint.lastRow;
  let { lastRow, errorFileBytes, rowsSaved, rowsFailed } = checkpoint;
  await resetErrorFile(jobId, errorFileBytes);
  if (resumedFromRow > 0) console.log(`Import ${jobId} continues after row ${resumedFromRow}`);

  let header: string[] = [];
  let valid: ImportRow[] = [];
  let bad: BadRow[] = [];
  let rowNumber = 0;
  let insertMs = 0;

  const writeErrors = async (rows: BadRow[]): Promise<number> => {
    if (rows.length === 0) return errorFileBytes;
    const lines = rows.map((row) => toCsvLine([row.rowNumber, row.reason, ...header.map((name) => row.record[name])]));
    if (errorFileBytes === 0) lines.unshift(toCsvLine(['row_number', 'error', ...header]));
    const text = lines.join('');
    await appendFile(errorFilePath(jobId), text);
    return errorFileBytes + Buffer.byteLength(text);
  };

  const flush = async (bytesRead: number): Promise<void> => {
    const insertStarted = performance.now();
    const batch = { jobId, firstRow: lastRow + 1, lastRow: rowNumber, valid, bad };
    const { saved, failed } = await saveBatch(batch, async (rows) => {
      errorFileBytes = await writeErrors(rows);
      return errorFileBytes;
    });
    insertMs += performance.now() - insertStarted;

    lastRow = rowNumber;
    rowsSaved += saved;
    rowsFailed += failed;
    valid = [];
    bad = [];
    // Percent comes from bytes: with a stream, the total number of rows isn't known until the end.
    const percent = Math.min(100, Math.floor((bytesRead / fileBytes) * 100));
    await onProgress({ percent, rowsDone: lastRow, rowsSaved, rowsFailed });
  };

  const file = createReadStream(filePath);
  const parser = file.pipe(
    parse({
      columns: (names: string[]) => (header = checkHeader(names)),
      info: true, // gives each row's byte position, and its error if it has the wrong number of columns
      relax_column_count: true, // without this, one such row would stop the import
      max_record_size: MAX_CSV_ROW_BYTES,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    }),
  );
  file.on('error', (error) => parser.destroy(error)); // pipe() doesn't pass errors on

  try {
    for await (const { record, info } of parser as AsyncIterable<{ record: CsvRecord; info: InfoRecord & { error?: CsvError } }>) {
      rowNumber += 1;
      if (rowNumber <= resumedFromRow) continue; // saved by the run that crashed

      try {
        if (info.error) throw new Error(`expected ${header.length} columns`);
        valid.push({ rowNumber, record, claim: toClaim(record, userIds) });
      } catch (error) {
        bad.push({ rowNumber, record, reason: error instanceof Error ? error.message : String(error) });
      }

      if (valid.length + bad.length >= config.importBatchSize) await flush(info.bytes);

      if (rowNumber % IMPORT_LOG_EVERY_ROWS === 0) {
        const rowsPerSec = Math.round((rowNumber - resumedFromRow) / (elapsedMs(started) / 1000));
        console.log(`${rowNumber} rows, ${rowsPerSec} rows/s, RSS ${bytesToMb(process.memoryUsage().rss)} MB`);
      }
    }
    if (valid.length + bad.length > 0) await flush(fileBytes); // the last batch is usually smaller
  } finally {
    file.destroy();
  }

  const totalMs = elapsedMs(started);
  return {
    rowsSaved,
    rowsFailed,
    resumedFromRow,
    rowsPerSec: Math.round((rowNumber - resumedFromRow) / (totalMs / 1000)),
    // Highest memory use since the worker started, so restart the worker before each measurement.
    peakRssMb: bytesToMb(process.resourceUsage().maxRSS * 1024),
    timingsMs: { insert: Math.round(insertMs), total: totalMs },
  };
}

// Loaded once per import, so an unknown user is found here and doesn't make Postgres reject a whole batch.
async function loadUserIds(): Promise<Set<number>> {
  const users = await AppDataSource.getRepository(User).find({ select: { id: true } });
  return new Set(users.map((user) => user.id));
}

// Removes error lines written by a batch that never committed: its rows are checked again in this run.
async function resetErrorFile(jobId: string, committedBytes: number): Promise<void> {
  const errorFile = errorFilePath(jobId);
  if (committedBytes === 0) return rm(errorFile, { force: true });
  const { size } = await stat(errorFile);
  if (size < committedBytes) throw new Error(`error file ${errorFile} is incomplete`);
  await truncate(errorFile, committedBytes);
}

// A wrong header would make every row bad, so it fails the whole import instead.
function checkHeader(names: string[]): string[] {
  const missing = IMPORT_COLUMNS.filter((column) => !names.includes(column));
  if (missing.length > 0) throw new Error(`the CSV header is missing: ${missing.join(', ')}`);
  return names;
}

// Turns one CSV row into a claim, or throws saying what is wrong with it.
function toClaim(row: CsvRecord, userIds: Set<number>): NewClaim {
  for (const column of IMPORT_COLUMNS) {
    if (!row[column]) throw new Error(`${column} is missing`);
  }

  const userId = Number(row.user_id);
  const amount = Number(row.amount);
  const createdAt = new Date(row.created_at ?? '');

  if (!Number.isInteger(userId) || userId < 1) throw new Error(`invalid user_id "${row.user_id}"`);
  if (!userIds.has(userId)) throw new Error(`user ${userId} does not exist`);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`invalid amount "${row.amount}"`);
  if (amount > MAX_CLAIM_AMOUNT) throw new Error(`amount "${row.amount}" is too big`);
  if (!CLAIM_STATUSES.includes(row.status as ClaimStatus)) throw new Error(`invalid status "${row.status}"`);
  if (!DEPARTMENTS.includes(row.department as Department)) throw new Error(`invalid department "${row.department}"`);
  if (Number.isNaN(createdAt.getTime())) throw new Error(`invalid created_at "${row.created_at}"`);

  return { userId, amount, status: row.status as ClaimStatus, department: row.department as Department, createdAt };
}
