import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { config } from '../config.js';
import { REPORT_TOP_USERS } from '../constants/reports.constants.js';
import { AppDataSource } from '../db/data-source.js';
import { Claim } from '../db/entities/Claim.js';
import { Report } from '../db/entities/Report.js';
import type {
  Bucket,
  Department,
  EmailMessage,
  GeneratedReport,
  PdfResult,
  ReportFilters,
  ReportPdfClaim,
  ReportJobSnapshot,
  ReportRequest,
  ReportTotals,
  UserTotal,
} from '../types/index.js';
import { addToBucket, capitalize, elapsedMs, formatMoney, roundBuckets, roundMoney } from '../utils/index.js';
import { sendEmail } from './email.service.js';
import { generatePdfInWorker } from './report-pdf-worker.service.js';
import { getUserOrFail } from './users.service.js';

// Called by the BullMQ process worker. The immutable snapshot is persisted before
// the email call so retries reuse the same message and attachment bytes.
export async function generateReport({ userId, ...filters }: ReportRequest, jobId: string): Promise<GeneratedReport> {
  const reports = AppDataSource.getRepository(Report);
  let report = await reports.findOneBy({ jobId });
  let snapshot = report?.jobSnapshot ?? null;
  let saveMs = 0;

  if (!snapshot) {
    const user = await getUserOrFail(userId);

    let started = performance.now();
    const claims = await findClaims(filters);
    const queryMs = elapsedMs(started);

    started = performance.now();
    const totals = calculateTotals(claims, filters);
    const totalsMs = elapsedMs(started);

    started = performance.now();
    // posix join: the path is stored in the DB, so keep "/" even on Windows.
    const filePath = path.posix.join(config.reportsDir, `${filters.department}-${randomUUID()}.pdf`);
    const pdfClaims: ReportPdfClaim[] = claims.map((claim) => ({
      id: claim.id,
      userId: claim.userId,
      amount: claim.amount,
      status: claim.status,
      createdAt: claim.createdAt.toISOString(),
    }));
    const pdf = await generatePdfInWorker({ totals, claims: pdfClaims, filePath });
    const pdfMs = elapsedMs(started);

    const generatedSnapshot: ReportJobSnapshot = {
      totals,
      pdf,
      emailMessage: buildReportEmail(user.email, totals, pdf),
      timingsMs: { query: queryMs, totals: totalsMs, pdf: pdfMs },
    };

    started = performance.now();
    report = await saveReportSnapshot(jobId, user.id, filters.department, pdf.filePath, generatedSnapshot);
    saveMs = elapsedMs(started);
    snapshot = report.jobSnapshot;
  }

  if (!report || !snapshot) throw new Error(`Report snapshot for job ${jobId} was not persisted`);

  const started = performance.now();
  const email = await sendEmail(snapshot.emailMessage, `report-${jobId}`);
  const emailMs = elapsedMs(started);

  return {
    reportId: report.id,
    createdAt: report.createdAt,
    totals: snapshot.totals,
    pdf: snapshot.pdf,
    email,
    timingsMs: { ...snapshot.timingsMs, email: emailMs, save: saveMs },
  };
}

async function saveReportSnapshot(
  jobId: string,
  userId: number,
  department: Department,
  filePath: string,
  snapshot: ReportJobSnapshot,
): Promise<Report> {
  const reports = AppDataSource.getRepository(Report);
  // Insert once. A concurrent retry that loses this unique-key race reads the
  // winner's snapshot, ensuring every attempt sends the exact same email body.
  await reports
    .createQueryBuilder()
    .insert()
    .into(Report)
    .values({ jobId, userId, department, filePath, jobSnapshot: snapshot })
    .orIgnore()
    .execute();

  let report = await reports.findOneBy({ jobId });
  if (!report) throw new Error(`Report for job ${jobId} was not persisted`);

  // Support rows from jobs persisted before job snapshots were introduced.
  if (!report.jobSnapshot) {
    await reports
      .createQueryBuilder()
      .update(Report)
      .set({ filePath, jobSnapshot: snapshot })
      .where('"job_id" = :jobId AND "job_snapshot" IS NULL', { jobId })
      .execute();
    report = await reports.findOneBy({ jobId });
  }

  if (!report?.jobSnapshot) throw new Error(`Report snapshot for job ${jobId} was not persisted`);
  return report;
}

function findClaims(filters: ReportFilters): Promise<Claim[]> {
  return AppDataSource.getRepository(Claim).find({
    where: { department: filters.department, ...(filters.status && { status: filters.status }) },
    order: { createdAt: 'ASC' },
  });
}

// Totals in JS rather than SQL SUM/GROUP BY: this is CPU work we want to observe.
function calculateTotals(claims: Claim[], filters: ReportFilters): ReportTotals {
  const byStatus: Record<string, Bucket> = {};
  const byMonth: Record<string, Bucket> = {};
  const byUser: Record<string, Bucket> = {};
  let totalAmount = 0;

  for (const claim of claims) {
    totalAmount += claim.amount;
    addToBucket(byStatus, claim.status, claim.amount);
    addToBucket(byMonth, claim.createdAt.toISOString().slice(0, 7), claim.amount);
    addToBucket(byUser, String(claim.userId), claim.amount);
  }

  const topUsers: UserTotal[] = Object.entries(roundBuckets(byUser))
    .map(([userId, b]) => ({ userId: Number(userId), ...b }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, REPORT_TOP_USERS);

  return {
    filters,
    count: claims.length,
    totalAmount: roundMoney(totalAmount),
    byStatus: roundBuckets(byStatus),
    byMonth: roundBuckets(byMonth),
    topUsers,
  };
}

function buildReportEmail(to: string, totals: ReportTotals, pdf: PdfResult): EmailMessage {
  const { department, status } = totals.filters;
  const scope = `${capitalize(department)}${status ? ` (${status})` : ''}`;

  return {
    from: config.email.from,
    to,
    subject: `Your ${scope} claims report`,
    text: [
      'Hello,',
      '',
      `Your ${scope} claims report is attached.`,
      `Claims: ${totals.count.toLocaleString('en-US')}`,
      `Total amount: ${formatMoney(totals.totalAmount)}`,
      '',
      'ProcessFlow',
    ].join('\n'),
    attachments: [{ filename: path.basename(pdf.filePath), path: pdf.filePath, contentType: 'application/pdf' }],
  };
}
