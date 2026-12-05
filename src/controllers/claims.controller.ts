import type { Request, Response } from 'express';
import { DEFAULT_PAGE_SIZE, DEPARTMENTS, MAX_PAGE_SIZE } from '../constants/claims.constants.js';
import { listClaims, listClaimsWithUsers, summarizeClaims } from '../services/claims.service.js';
import type { Department } from '../types/index.js';

// GET /claims?page=1&pageSize=50
export async function getClaims(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize) || DEFAULT_PAGE_SIZE));

  const items = await listClaims({ page, pageSize });

  res.json({ page, pageSize, items });
}

// GET /claims/with-users?page=1&pageSize=50
export async function getClaimsWithUsers(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize) || DEFAULT_PAGE_SIZE));

  const items = await listClaimsWithUsers({ page, pageSize });

  res.json({ page, pageSize, items });
}

// GET /claims/summary?department=health
export async function getClaimsSummary(req: Request, res: Response) {
  const { department } = req.query;

  if (typeof department !== 'string' || !DEPARTMENTS.includes(department as Department)) {
    res.status(400).json({ error: `department is required, one of: ${DEPARTMENTS.join(', ')}` });
    return;
  }

  const summary = await summarizeClaims(department as Department);
  res.json(summary);
}
