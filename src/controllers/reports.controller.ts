import type { Request, Response } from 'express';
import { CLAIM_STATUSES, DEPARTMENTS } from '../constants/claims.constants.js';
import { HttpError, NotFoundError } from '../errors/http-error.js';
import { enqueueReport, reportQueue } from '../queues/report.queue.js';
import { getUserOrFail } from '../services/users.service.js';
import type { ClaimStatus, Department } from '../types/index.js';

// POST /reports  body: { "userId": 1, "department": "health", "status"?: "approved" }
export async function createReport(req: Request, res: Response) {
  const { userId, department, status } = req.body ?? {};

  if (!Number.isInteger(userId) || userId < 1) {
    res.status(400).json({ error: 'userId is required and must be a positive integer' });
    return;
  }
  if (!DEPARTMENTS.includes(department)) {
    res.status(400).json({ error: `department is required, one of: ${DEPARTMENTS.join(', ')}` });
    return;
  }
  if (status !== undefined && !CLAIM_STATUSES.includes(status)) {
    res.status(400).json({ error: `status must be one of: ${CLAIM_STATUSES.join(', ')}` });
    return;
  }

  const request = {
    userId,
    department: department as Department,
    ...(status && { status: status as ClaimStatus }),
  };

  // Preserve the synchronous endpoint's 404 for unknown users before accepting a job.
  await getUserOrFail(userId);

  const jobId = await enqueueReport(request);
  res.status(202).json({
    jobId,
    status: 'queued',
    statusUrl: `/reports/jobs/${jobId}`,
  });
}

// GET /reports/jobs/:jobId
export async function getReportJobStatus(req: Request, res: Response) {
  const jobId = req.params.jobId;
  if (typeof jobId !== 'string') throw new HttpError(400, 'jobId must be a single string');

  const job = await reportQueue.getJob(jobId);
  if (!job) throw new NotFoundError(`report job ${jobId} not found`);

  const state = await job.getState();
  if (state === 'unknown') throw new NotFoundError(`report job ${jobId} not found`);

  const status = state === 'active'
    ? 'active'
    : state === 'completed'
      ? 'completed'
      : state === 'failed'
        ? 'failed'
        : 'queued';

  res.json({
    jobId,
    status,
    ...(status === 'completed' && { result: job.returnvalue }),
    ...(status === 'failed' && { error: job.failedReason || 'Report job failed' }),
  });
}
