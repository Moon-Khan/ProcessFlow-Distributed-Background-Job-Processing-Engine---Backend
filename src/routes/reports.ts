import { Router } from 'express';
import { createReport, getReportJobStatus } from '../controllers/reports.controller.js';

export const reportsRouter = Router();

reportsRouter.post('/', createReport);
reportsRouter.get('/jobs/:jobId', getReportJobStatus);
