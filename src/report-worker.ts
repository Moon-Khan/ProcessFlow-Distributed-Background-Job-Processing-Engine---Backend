import { UnrecoverableError, Worker } from 'bullmq';
import { AppDataSource } from './db/data-source.js';
import { NotFoundError } from './errors/http-error.js';
import { GENERATE_REPORT_JOB, REPORT_QUEUE_NAME, reportQueueConnection } from './queues/report-queue.config.js';
import { generateReport } from './services/reports.service.js';
import type { GeneratedReport, ReportJobData } from './types/index.js';

async function main() {
  await AppDataSource.initialize();
  console.log('Report worker connected to Postgres');

  const worker = new Worker<ReportJobData, GeneratedReport>(
    REPORT_QUEUE_NAME,
    async (job) => {
      if (job.name !== GENERATE_REPORT_JOB) {
        throw new UnrecoverableError(`Unsupported job type: ${job.name}`);
      }
      if (!job.id) {
        throw new UnrecoverableError('Report job is missing its BullMQ job ID');
      }

      try {
        return await generateReport(job.data, job.id);
      } catch (error) {
        // A deleted or invalid user will not appear on another attempt.
        if (error instanceof NotFoundError) throw new UnrecoverableError(error.message);
        throw error;
      }
    },
    { connection: reportQueueConnection() },
  );

  worker.on('active', (job) => {
    console.log(`Report job ${job.id} started`);
  });
  worker.on('completed', (job) => {
    console.log(`Report job ${job.id} completed`);
  });
  worker.on('failed', (job, error) => {
    console.error(`Report job ${job?.id ?? '(unknown)'} failed:`, error);
  });
  worker.on('error', (error) => {
    console.error('Report worker error:', error);
  });

  console.log(`Report worker listening on queue "${REPORT_QUEUE_NAME}"`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; closing report worker`);

    await worker.close();
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch(async (error) => {
  console.error('Failed to start report worker:', error);
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
  process.exitCode = 1;
});
