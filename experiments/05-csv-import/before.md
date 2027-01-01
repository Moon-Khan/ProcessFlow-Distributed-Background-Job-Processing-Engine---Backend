# Phase 5 results: before (naive import, `p05` @ 3433886)

Measured 2027-01-01 on Windows 11, 16 GB RAM, Docker for Postgres 17 and Redis 7. One run per test.
The worker was restarted before each test. Starting data: 500 users, 100,000 claims.

## Results

| Test | File | Memory limit | Result | Rows saved | Peak process memory |
|---|---|---|---|---|---|
| A | 10k valid rows (1.9 MB) | none | completed in 42.6 s, **235 rows/s** | 10,000 | 212 MB |
| B | 500k rows, row 1000 bad (96.3 MB) | none | failed at row 1000 | 999 | **520 MB** |
| C | same as B | 256 MB Node heap | **no crash**, failed at row 1000 | 999 | 483 MB |
| D | same as B | 256 MB container | **OOM-killed** (exit 137) | 0 | over the limit |

Reading and parsing the 500k file alone with a smaller Node heap: 192 MB and 128 MB both crash with
`JavaScript heap out of memory` (exit 134).

- Time for 500k valid rows: **about 35 minutes**, estimated from 235 rows/s (not run in full).
- Test A: saving took 42.4 s of the 42.6 s, parsing only 0.19 s. Postgres counted about one commit per row.
- Tests B and C: reading and parsing 500k rows took about 5-5.5 s before the first row was saved.

## Issues
1. **Memory grows with the file.** The whole file and every parsed row are in memory together.
2. **Slow.** Each row is its own transaction.
3. **One bad row stops the import**, and the rows before it stay in the database.
4. **A crashed import looks like it is still running.** After the OOM kill the job stayed `active`. It became `failed`
   (`job stalled more than allowable limit`) about a minute after a worker was started again.

## Hypothesis check
- "With a 256 MB limit, the worker runs out of memory before it saves the first row": true for a 256 MB container,
  **false for the 256 MB heap limit** (`npm run worker:import:256m`). The file buffer lives outside the heap.
- "Without the limit it finishes, but slowly": slow is confirmed by test A. A full 500k import was not run.

## Container test
```bash
docker run --rm --memory 256m --memory-swap 256m --network processflow_default -v "$PWD:/app" -w /app \
  -e DB_HOST=postgres -e DB_PORT=5432 -e REDIS_HOST=redis node:24-alpine node dist/import-worker.js
```
