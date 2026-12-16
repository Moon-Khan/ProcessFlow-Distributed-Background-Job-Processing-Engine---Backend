import { Worker } from 'bullmq';
import { AppDataSource } from './db/data-source.js';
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
        throw new Error(`Unsupported job type: ${job.name}`);
      }

      return generateReport(job.data);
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
