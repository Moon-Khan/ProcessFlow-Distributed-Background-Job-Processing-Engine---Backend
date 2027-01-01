import { MAX_IMPORT_BATCH_SIZE } from './constants/imports.constants.js';

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isNaN(value)) throw new Error(`Env var ${name} must be a number, got "${raw}"`);
  return value;
}

function str(name: string, fallback: string): string {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? fallback : raw;
}

function intBetween(name: string, fallback: number, min: number, max: number): number {
  const value = num(name, fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Env var ${name} must be a whole number from ${min} to ${max}, got "${value}"`);
  }
  return value;
}

export const config = {
  port: num('PORT', 3000),
  // Off by default: console.log under heavy load is itself a bottleneck.
  logRequests: str('LOG_REQUESTS', 'false') === 'true',
  // Where generated PDFs are written, relative to the working directory. Git-ignored.
  reportsDir: str('REPORTS_DIR', 'reports'),
  // Where uploaded CSV files wait for the import worker. Git-ignored.
  uploadsDir: str('UPLOADS_DIR', 'uploads'),
  // CSV rows handled per transaction by the import worker.
  importBatchSize: intBetween('IMPORT_BATCH_SIZE', 1000, 1, MAX_IMPORT_BATCH_SIZE),
  email: {
    // An IP, not "localhost": Nodemailer resolves hostnames through DNS (not the hosts file),
    // and a slow or offline DNS server then fails every email.
    smtpHost: str('SMTP_HOST', '127.0.0.1'),
    smtpPort: num('SMTP_PORT', 1025),
    from: str('EMAIL_FROM', 'ProcessFlow Reports <reports@securelife.test>'),
  },
  db: {
    host: str('DB_HOST', 'localhost'),
    port: num('DB_PORT', 5433),
    user: str('DB_USER', 'processflow'),
    password: str('DB_PASSWORD', 'processflow'),
    name: str('DB_NAME', 'processflow'),
    poolMax: num('DB_POOL_MAX', 10),
    logging: str('DB_LOGGING', 'false') === 'true',
  },
  redis: {
    host: str('REDIS_HOST', 'localhost'),
    port: num('REDIS_PORT', 6379),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  cache: {
    summaryTtlSeconds: num('CACHE_SUMMARY_TTL_SECONDS', 30),
  },
};
