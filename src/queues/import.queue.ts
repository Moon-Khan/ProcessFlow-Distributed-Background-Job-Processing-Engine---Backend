import { Queue } from 'bullmq';
import type { ImportJobData, ImportResult } from '../types/index.js';
import { IMPORT_CLAIMS_JOB, IMPORT_QUEUE_NAME } from './import-queue.config.js';
import { reportQueueConnection } from './report-queue.config.js';

// The job carries only the file path: 100 MB of CSV does not belong in Redis.
export const importQueue = new Queue<ImportJobData, ImportResult>(IMPORT_QUEUE_NAME, {
  connection: reportQueueConnection(),
  defaultJobOptions: {
    // One attempt: retries are Phase 7. A rerun would be safe, it continues after the last saved batch.
    attempts: 1,
    removeOnComplete: { age: 60 * 60, count: 50 },
    removeOnFail: { age: 7 * 24 * 60 * 60, count: 100 },
  },
});

export async function enqueueImport(jobId: string, data: ImportJobData): Promise<void> {
  await importQueue.add(IMPORT_CLAIMS_JOB, data, { jobId });
}
