import { buildPdfDefinition } from '../services/report-pdf-definition.js';
import { generatePdf } from '../services/pdf.service.js';
import type { PdfResult, ReportPdfTask } from '../types/index.js';

export default function generateReportPdf({ totals, claims, filePath }: ReportPdfTask): Promise<PdfResult> {
  return generatePdf(buildPdfDefinition(totals, claims), filePath);
}
