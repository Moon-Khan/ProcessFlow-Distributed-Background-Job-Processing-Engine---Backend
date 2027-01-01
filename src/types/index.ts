import type { CLAIM_STATUSES, DEPARTMENTS } from '../constants/claims.constants.js';

// ---- Jobs ----
export type JobStatus = 'queued' | 'active' | 'completed' | 'failed';

// ---- Claims ----
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export type Department = (typeof DEPARTMENTS)[number];

export interface Pagination {
  page: number;
  pageSize: number;
}

// ---- Totals ----
export interface Bucket {
  count: number;
  amount: number;
}

export interface ClaimSummary {
  department: Department;
  totalClaims: number;
  totalAmount: number;
  byStatus: Record<ClaimStatus, Bucket>;
}

// ---- Imports ----
export type CsvRecord = Record<string, string | undefined>; // column name -> value

export interface NewClaim {
  userId: number;
  amount: number;
  status: ClaimStatus;
  department: Department;
  createdAt: Date;
}

export interface ImportRow {
  rowNumber: number; // 1 = the first row after the header
  record: CsvRecord;
  claim: NewClaim;
}

export interface BadRow {
  rowNumber: number;
  record: CsvRecord;
  reason: string;
}

export interface ImportCheckpoint {
  lastRow: number;
  errorFileBytes: number;
  rowsSaved: number;
  rowsFailed: number;
}

export interface ImportProgress {
  percent: number;
  rowsDone: number;
  rowsSaved: number;
  rowsFailed: number;
}

export interface ImportJobData {
  filePath: string;
}

export interface ImportResult {
  rowsSaved: number;
  rowsFailed: number;
  resumedFromRow: number; // 0 unless an earlier run crashed
  rowsPerSec: number; // this run only, bad rows included
  peakRssMb: number;
  timingsMs: { insert: number; total: number };
}

// ---- Reports ----
export interface ReportFilters {
  department: Department;
  status?: ClaimStatus;
}

export interface UserTotal extends Bucket {
  userId: number;
}

export interface ReportTotals {
  filters: ReportFilters;
  count: number;
  totalAmount: number;
  byStatus: Record<string, Bucket>;
  byMonth: Record<string, Bucket>; // key: "YYYY-MM"
  topUsers: UserTotal[];
}

// Immutable inputs for email retries: a retry resends this exact message instead
// of re-rendering a different PDF and body.
export interface ReportJobSnapshot {
  totals: ReportTotals;
  pdf: PdfResult;
  emailMessage: EmailMessage;
  timingsMs: { query: number; totals: number; pdf: number };
}

export interface ReportRequest extends ReportFilters {
  userId: number; // who asked for the report; the PDF is emailed to them
}

// BullMQ stores this small request in Redis; workers reload claims and the user from Postgres.
export type ReportJobData = ReportRequest;

export type ReportJobStatus = JobStatus;

// POST /reports will return this after enqueuing, without waiting for PDF/email work.
export interface ReportJobSubmissionResponse {
  jobId: string;
  status: 'queued';
  statusUrl: string;
}

// Contract for GET /reports/jobs/:jobId polling.
export interface ReportJobStatusResponse {
  jobId: string;
  status: ReportJobStatus;
  result?: GeneratedReport;
  error?: string;
}

export interface GeneratedReport {
  reportId: number;
  createdAt: Date;
  totals: ReportTotals;
  pdf: PdfResult;
  email: EmailResult;
  timingsMs: { query: number; totals: number; pdf: number; email: number; save: number };
}

export interface ReportPdfClaim {
  id: number;
  userId: number;
  amount: number;
  status: ClaimStatus;
  createdAt: string;
}

export interface ReportPdfTask {
  totals: ReportTotals;
  claims: ReportPdfClaim[];
  filePath: string;
}

// ---- Email (generic: knows nothing about reports) ----
export interface EmailAttachment {
  filename: string;
  path: string; // read from disk while sending, so large files aren't held in memory
  contentType?: string;
}

export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
}

export interface EmailResult {
  messageId: string;
  to: string;
}

// ---- PDF (generic: knows nothing about claims or reports) ----
export type PdfAlign = 'left' | 'center' | 'right';
export type PdfCell = string | number;

export interface PdfColumn {
  header: string;
  width: number; // fraction of the content width; a table's widths should add up to 1
  align?: PdfAlign;
}

export type PdfSection =
  | { type: 'keyValue'; title?: string; items: Array<{ label: string; value: PdfCell }> }
  | { type: 'table'; title?: string; columns: PdfColumn[]; rows: PdfCell[][] }
  | { type: 'pageBreak' };

export interface PdfDocumentDefinition {
  title: string;
  subtitle?: string;
  sections: PdfSection[];
}

export interface PdfResult {
  filePath: string;
  pages: number;
  bytes: number;
}

// ---- Metrics ----
export interface RouteStats {
  count: number;
  totalMs: number;
  maxMs: number;
  statuses: Record<string, number>;
}

export interface PgPool {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
}
