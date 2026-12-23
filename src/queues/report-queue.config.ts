import { config } from '../config.js';

export const REPORT_QUEUE_NAME = 'report-generation';
export const GENERATE_REPORT_JOB = 'generate-report';

// Return fresh connection options; BullMQ creates and manages its own Redis connections.
export function reportQueueConnection() {
  return {
    host: config.redis.host,
    port: config.redis.port,
    password: config.redis.password,
    // BullMQ workers use blocking Redis commands and require this to be null.
    maxRetriesPerRequest: null,
  };
}
