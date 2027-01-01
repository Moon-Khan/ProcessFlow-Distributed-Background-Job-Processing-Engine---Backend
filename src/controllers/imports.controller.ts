import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { HttpError, NotFoundError } from '../errors/http-error.js';
import { enqueueImport, importQueue } from '../queues/import.queue.js';
import { deleteUpload, errorFilePath, saveUpload } from '../services/imports.service.js';
import { toJobStatus } from '../utils/index.js';

// POST /claims/imports  Content-Type: text/csv, body: the CSV file itself
export async function createImport(req: Request, res: Response) {
  if (!req.is('text/csv')) throw new HttpError(415, 'send the CSV file as the request body with Content-Type: text/csv');

  const jobId = randomUUID();
  const { filePath, bytes } = await saveUpload(req, jobId);
  if (bytes === 0) {
    await deleteUpload(filePath);
    throw new HttpError(400, 'the CSV file is empty');
  }

  try {
    await enqueueImport(jobId, { filePath });
  } catch (error) {
    await deleteUpload(filePath); // no job will ever read it
    throw error;
  }
  res.status(202).json({ jobId, status: 'queued', bytes, statusUrl: `/claims/imports/${jobId}` });
}

// GET /claims/imports/:jobId
export async function getImportStatus(req: Request, res: Response) {
  const jobId = req.params.jobId;
  if (typeof jobId !== 'string') throw new HttpError(400, 'jobId must be a single string');

  const job = await importQueue.getJob(jobId);
  const state = await job?.getState();
  if (!job || !state || state === 'unknown') throw new NotFoundError(`import job ${jobId} not found`);

  const status = toJobStatus(state);
  res.json({
    jobId,
    status,
    ...(status === 'active' && typeof job.progress === 'object' && { progress: job.progress }),
    ...(status === 'completed' && { result: job.returnvalue }),
    ...(status === 'completed' && job.returnvalue.rowsFailed > 0 && { errorsUrl: `/claims/imports/${jobId}/errors` }),
    ...(status === 'failed' && { error: job.failedReason || 'Import job failed' }),
  });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// GET /claims/imports/:jobId/errors  the bad rows as a CSV file, each with its row number and reason
export async function getImportErrors(req: Request, res: Response) {
  const jobId = req.params.jobId;
  // The id becomes part of a file path, so accept nothing but a UUID.
  if (typeof jobId !== 'string' || !UUID.test(jobId)) throw new HttpError(400, 'jobId must be a UUID');

  const state = await importQueue.getJobState(jobId);
  // "unknown" = finished long ago and removed from Redis; its error file is still on disk.
  if (state !== 'unknown' && !['completed', 'failed'].includes(toJobStatus(state))) {
    throw new HttpError(409, `import job ${jobId} is still running`);
  }

  const filePath = errorFilePath(jobId);
  if (!existsSync(filePath)) throw new NotFoundError(`import job ${jobId} has no error file`);
  res.download(path.resolve(filePath), `errors-${jobId}.csv`);
}
