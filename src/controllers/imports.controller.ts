import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { HttpError, NotFoundError } from '../errors/http-error.js';
import { enqueueImport, importQueue } from '../queues/import.queue.js';
import { deleteUpload, saveUpload } from '../services/imports.service.js';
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
    ...(status === 'completed' && { result: job.returnvalue }),
    ...(status === 'failed' && { error: job.failedReason || 'Import job failed' }),
  });
}
