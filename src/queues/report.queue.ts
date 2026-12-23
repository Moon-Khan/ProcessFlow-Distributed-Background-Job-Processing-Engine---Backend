import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import type { GeneratedReport, ReportJobData } from '../types/index.js';
import { GENERATE_REPORT_JOB, REPORT_QUEUE_NAME, reportQueueConnection } from './report-queue.config.js';

// Queue data contains only the requesting user and report filters. The worker reads
// report data from Postgres when it starts processing the job.
export const reportQueue = new Queue<ReportJobData, GeneratedReport>(REPORT_QUEUE_NAME, {
  connection: reportQueueConnection(),
  defaultJobOptions: {
    // Three total attempts, with exponential backoff starting at 1 s and 50% jitter.
    attempts: 3,
    backoff: { type: 'exponential', delay: 1_000, jitter: 0.5 },
    // Retain finished jobs temporarily so clients can poll their result or failure.
    removeOnComplete: { age: 60 * 60, count: 50 },
    removeOnFail: { age: 7 * 24 * 60 * 60, count: 100 },
  },
});

export async function enqueueReport(data: ReportJobData): Promise<string> {
  const jobId = randomUUID();
  await reportQueue.add(GENERATE_REPORT_JOB, data, { jobId });
  return jobId;
}
