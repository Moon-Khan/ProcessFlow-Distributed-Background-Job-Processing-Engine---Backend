import { availableParallelism } from 'node:os';
import path from 'node:path';
import Piscina from 'piscina';
import { HttpError } from '../errors/http-error.js';
import type { PdfResult, ReportPdfTask } from '../types/index.js';

const isTypeScript = __filename.endsWith('.ts');
const workerFile = path.resolve(
  __dirname,
  '../workers',
  `report-pdf.worker.${isTypeScript ? 'ts' : 'js'}`,
);
const maxThreads = Math.max(1, availableParallelism() - 1);

const pool = new Piscina<ReportPdfTask, PdfResult>({
  filename: workerFile,
  minThreads: 1,
  maxThreads,
  idleTimeout: 30_000,
  maxQueue: 'auto',
});

export function generatePdfInWorker(task: ReportPdfTask): Promise<PdfResult> {
  if (pool.queueSize >= pool.options.maxQueue) {
    throw new HttpError(503, 'PDF worker queue is full; retry the request later');
  }

  return pool.run(task);
}
