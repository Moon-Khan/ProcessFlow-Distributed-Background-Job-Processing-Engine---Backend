import { UnrecoverableError, Worker } from 'bullmq';
import { AppDataSource } from './db/data-source.js';
import { IMPORT_CLAIMS_JOB, IMPORT_QUEUE_NAME } from './queues/import-queue.config.js';
import { reportQueueConnection } from './queues/report-queue.config.js';
import { deleteUpload, importClaims } from './services/imports.service.js';
import type { ImportJobData, ImportResult } from './types/index.js';

// Separate process from the report worker: an import that runs out of memory must not kill reports.
async function main() {
  await AppDataSource.initialize();
  console.log('Import worker connected to Postgres');

  const worker = new Worker<ImportJobData, ImportResult>(
    IMPORT_QUEUE_NAME,
    async (job) => {
      if (job.name !== IMPORT_CLAIMS_JOB) throw new UnrecoverableError(`Unsupported job type: ${job.name}`);
      if (!job.id) throw new UnrecoverableError('Import job has no id');
      return importClaims(job.id, job.data.filePath, (progress) => job.updateProgress(progress));
    },
    {
      connection: reportQueueConnection(),
      // If the worker dies mid-import, run the job once more: import_batches makes it continue where it stopped.
      // Only once, so a file that always crashes the worker can't crash it forever.
      maxStalledCount: 1,
    },
  );

  worker.on('active', (job) => console.log(`Import job ${job.id} started`));
  worker.on('completed', (job, result) => {
    console.log(`Import job ${job.id} completed`, result);
    // Deleted only now: a rerun after a crash still needs the file. A failed import keeps it for inspection.
    deleteUpload(job.data.filePath).catch((error) => console.error('Could not delete the upload:', error));
  });
  worker.on('failed', (job, error) => console.error(`Import job ${job?.id ?? '(unknown)'} failed: ${error.message}`));
  worker.on('error', (error) => console.error('Import worker error:', error));

  console.log(`Import worker listening on queue "${IMPORT_QUEUE_NAME}"`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; closing import worker`);

    await worker.close();
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch(async (error) => {
  console.error('Failed to start import worker:', error);
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
  process.exitCode = 1;
});
