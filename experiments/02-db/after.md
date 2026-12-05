# Phase 2 results: after database fixes

## Summary aggregation plan after index

Measured 2026-12-05 from user-provided `EXPLAIN (ANALYZE, BUFFERS)` output for `department = 'health'`, after applying the `(department, status)` index migration.

| State | Plan | Execution time | Rows matched | Buffers reported |
|---|---|---:|---:|---:|
| Before index | Sequential scan + hash aggregate | 16.646 ms | 20,257 | 834 shared hits |
| After index | Bitmap index scan + bitmap heap scan + hash aggregate | 10.350 ms | 20,257 | 834 shared hits + 19 reads |

The one after-index run was 6.296 ms (about 37.8%) faster than the one before-index run. The planner chose `IDX_claims_department_status`. Both plans visited 834 heap blocks, so the index reduced execution time but did not avoid reading the table pages holding matching claims. This is a single-run comparison; cache state and measurement noise mean the percentage is indicative, not a controlled benchmark.

An additional plan for `department = 'travel'` also chose the bitmap index scan, matched 20,156 rows, used 834 heap blocks (18 reads, 835 hits reported in the scan), and completed in 9.589 ms.

## Concurrent endpoint tests

User-run autocannon results, all for 15 seconds:

| Endpoint | Connections | Requests | Req/s avg | Latency avg | p50 | p97.5 | p99 | Max | Errors shown |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `/claims/summary?department=health` | 20 | ~5,000 | 314.94 | 63.03 ms | 60 ms | 103 ms | 115 ms | 190 ms | None |
| `/claims/summary?department=health` | 200 | ~5,000 | 313.34 | 628.28 ms | 620 ms | 771 ms | 786 ms | 896 ms | None |
| `/claims/with-users?page=1&pageSize=50` | 20 | ~6,000 | 407.87 | 48.59 ms | 42 ms | 92 ms | 159 ms | 282 ms | None |

The 20-connection summary run had about 314.94 req/s at 63.03 ms average latency. At 200 connections, throughput stayed about the same (313.34 req/s), while average latency rose to 628.28 ms. This is consistent with requests queuing behind the configured TypeORM pool (`DB_POOL_MAX=10`); the output showed no errors. The test did not record live PostgreSQL connection counts, so it does not independently confirm the connection peak.

The joined claims/users endpoint reported about 407.87 req/s at 48.59 ms average latency, versus the before run's 12 req/s and 1,541.63 ms average. The before output reported 200 requests; the after output reported roughly 6,000, with no errors shown. The changes are substantial, though machine/seed metadata and controlled repetitions are absent.

For the summary endpoint at 20 connections, the before run reported 1,000 requests, 900 errors, and 7,732.98 ms average latency, versus about 5,000 requests, no errors shown, and 63.03 ms average latency after the pool and index changes. Error causes from the before run were not recorded, so the improvement is measured but its cause cannot be isolated to the pool versus index.
