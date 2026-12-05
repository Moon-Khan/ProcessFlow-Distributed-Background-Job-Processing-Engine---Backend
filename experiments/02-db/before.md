# Phase 2 results: before database fixes

Measured 2026-12-05 from user-provided autocannon output. The test targeted `GET /claims/summary?department=health` with 20 concurrent connections for 15 seconds. Machine, seed size, and database state were not recorded, so treat this as an initial baseline rather than a controlled comparison.

## Concurrent summary requests

| Connections | Duration | Requests | Errors | Timeouts | Req/s avg | Latency avg | p50 | p97.5 | p99 | Max |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 20 | 15 s | 1,000 | 900 | 0 | 37.4 | 7,732.98 ms | 7,877 ms | 13,288 ms | 13,562 ms | 13,688 ms |

Autocannon reported 261 kB read. Its latency percentiles describe the requests for which it collected latency samples; the pasted output does not identify the 900 errors' status codes or causes.

## Interpretation

This run had high latency and a 90% error rate under 20 concurrent requests, indicating the current summary endpoint does not handle this load reliably. The implementation runs an unindexed department aggregation and creates a new PostgreSQL client per request. This is consistent with database query and connection pressure, but the output alone does not prove which caused the errors. Capture server/database logs and error status codes in the next run to distinguish them.

## Pre-index query plan

User ran the aggregation directly in PostgreSQL before adding the department index:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT status, COUNT(*) AS count, COALESCE(SUM(amount), 0)::float8 AS amount
FROM claims
WHERE department = 'health'
GROUP BY status;
```

The plan used a sequential scan: 100,000 rows scanned, 20,257 matched, and 79,743 removed by the filter. It read 834 shared buffers and completed in 16.646 ms (planning: 0.103 ms). This is the before-index comparison; one run's timing is not a stable benchmark.

## Reproduction

With the API and database running, execute from `backend`:

```powershell
npx autocannon -c 20 -d 15 "http://localhost:3000/claims/summary?department=health"
```

## Next comparison

Repeat the same command after the Phase 2 pool and index changes, keeping the seed size and machine the same where possible. Compare errors, latency percentiles, and throughput.
