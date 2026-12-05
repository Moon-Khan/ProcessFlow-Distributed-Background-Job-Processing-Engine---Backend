import { Router } from 'express';
import { getClaims, getClaimsSummary, getClaimsWithUsers } from '../controllers/claims.controller.js';

export const claimsRouter = Router();

claimsRouter.get('/summary', getClaimsSummary);
claimsRouter.get('/with-users', getClaimsWithUsers);
claimsRouter.get('/', getClaims);
