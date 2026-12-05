import { REPORT_TOP_USERS } from '../constants/reports.constants.js';
import type { Bucket, PdfCell, PdfDocumentDefinition, ReportPdfClaim, ReportTotals } from '../types/index.js';
import { capitalize, formatDate, formatMoney } from '../utils/index.js';

export function buildPdfDefinition(totals: ReportTotals, claims: ReportPdfClaim[]): PdfDocumentDefinition {
  const { department, status } = totals.filters;
  const amountColumns = [
    { header: 'Claims', width: 0.25, align: 'right' as const },
    { header: 'Amount', width: 0.35, align: 'right' as const },
  ];
  const bucketRows = (buckets: Record<string, Bucket>) =>
    Object.entries(buckets).map(([key, b]) => [capitalize(key), b.count, formatMoney(b.amount)]);

  return {
    title: `${capitalize(department)} claims report`,
    subtitle: `Generated ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`,
    sections: [
      {
        type: 'keyValue',
        title: 'Summary',
        items: [
          { label: 'Department', value: capitalize(department) },
          { label: 'Status', value: status ? capitalize(status) : 'All' },
          { label: 'Claims', value: totals.count.toLocaleString('en-US') },
          { label: 'Total amount', value: formatMoney(totals.totalAmount) },
        ],
      },
      {
        type: 'table',
        title: 'By status',
        columns: [{ header: 'Status', width: 0.4 }, ...amountColumns],
        rows: bucketRows(totals.byStatus),
      },
      {
        type: 'table',
        title: 'By month',
        columns: [{ header: 'Month', width: 0.4 }, ...amountColumns],
        rows: bucketRows(totals.byMonth),
      },
      {
        type: 'table',
        title: `Top ${REPORT_TOP_USERS} users by amount`,
        columns: [{ header: 'User ID', width: 0.4 }, ...amountColumns],
        rows: totals.topUsers.map((u) => [u.userId, u.count, formatMoney(u.amount)]),
      },
      { type: 'pageBreak' },
      {
        type: 'table',
        title: `Claim details (${totals.count.toLocaleString('en-US')})`,
        columns: [
          { header: 'Claim ID', width: 0.15, align: 'right' },
          { header: 'User ID', width: 0.15, align: 'right' },
          { header: 'Status', width: 0.2 },
          { header: 'Amount', width: 0.25, align: 'right' },
          { header: 'Created', width: 0.25, align: 'right' },
        ],
        rows: claims.map((claim): PdfCell[] => [
          claim.id,
          claim.userId,
          capitalize(claim.status),
          formatMoney(claim.amount),
          formatDate(new Date(claim.createdAt)),
        ]),
      },
    ],
  };
}
