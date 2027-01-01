import { Router } from 'express';
import { getClaims, getClaimsSummary, getClaimsWithUsers } from '../controllers/claims.controller.js';
import { createImport, getImportErrors, getImportStatus } from '../controllers/imports.controller.js';

export const claimsRouter = Router();

claimsRouter.get('/summary', getClaimsSummary);
claimsRouter.get('/with-users', getClaimsWithUsers);
claimsRouter.get('/', getClaims);
claimsRouter.post('/imports', createImport);
claimsRouter.get('/imports/:jobId', getImportStatus);
claimsRouter.get('/imports/:jobId/errors', getImportErrors);
