# Phase 2 N+1 results: before join

Measured 2026-12-05 from user-provided autocannon output. The test targeted `GET /claims/with-users?page=1&pageSize=50` with 20 concurrent connections for 15 seconds. Machine, seed size, and database state were not recorded, so treat this as an initial baseline rather than a controlled comparison.

| Connections | Duration | Requests | Errors reported | Req/s avg | Latency avg | p50 | p97.5 | p99 | Max |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 20 | 15 s | 200 | None shown | 12 | 1,541.63 ms | 1,572 ms | 2,173 ms | 2,310 ms | 2,317 ms |

Autocannon reported 2.09 MB read in 15.25 seconds. The output showed no error summary. The API SQL log excerpt contains repeated `SELECT ... FROM users ... WHERE id = $1 LIMIT 1` statements with different/repeated user IDs, confirming per-claim user lookups.

At page size 50, the implementation is expected to issue 1 claims query plus 50 sequential user queries per successful request: 51 queries/request, or approximately 10,200 SQL statements for 200 successful requests. The provided SQL excerpt is only a sample, so the total query count is inferred from the implementation rather than counted from the complete log.

## Reproduction

With `DB_LOGGING=true` and the API restarted, run from `backend`:

```powershell
npx autocannon -c 20 -d 15 "http://localhost:3000/claims/with-users?page=1&pageSize=50"
```

## Interpretation

The endpoint completed the reported workload with about 1.54 seconds average latency and 1.57 seconds median latency. The repeated individual user selects demonstrate the N+1 behavior; this run alone does not show that it caused database connection exhaustion or errors. Compare after replacing the loop with a join, using the same conditions and page size.
