# Phase 3: Redis cache baseline

## Goal

Measure the repeated database work performed by `GET /claims/summary` before adding
Redis cache-aside behavior.

## Test

Endpoint:

```text
GET /claims/summary?department=health
```

Command:

```powershell
npx.cmd autocannon `
  --connections 500 `
  --rate 500 `
  --duration 60 `
  --timeout 30 `
  --renderStatusCodes `
  "http://localhost:3000/claims/summary?department=health"
```

The requested rate was 500 requests per second. Autocannon reports the actual
completed rate separately.

## Results

| Metric | Result |
|---|---:|
| Duration | 60.77 s |
| Connections | 500 |
| Requested rate | 500 req/s |
| Actual average rate | 217.09 req/s |
| Total requests | 13,025 |
| HTTP errors | 0 |
| Status codes | 13,025 x 200 |
| Average latency | 2,276.56 ms |
| Median latency | 2,273 ms |
| p97.5 latency | 3,481 ms |
| p99 latency | 3,584 ms |
| Maximum latency | 3,835 ms |

Autocannon did not print an exact p95 value. The p97.5 value is recorded as the
available tail-latency measurement.

## Interpretation

The endpoint did not sustain the requested 500 req/s. Its completed throughput
was about 217 req/s while median latency rose to about 2.3 seconds. With 500
requests in flight, the result is consistent with a saturated database and
requests waiting behind the configured database pool.

This is the pre-cache comparison point. The cache experiment should repeat this
same command after Redis cache-aside is implemented.

## Notes

The PostgreSQL stats file from the earlier 100-connection run is
`phase3-postgres-stats.csv`. CPU and memory readings for this 500-connection run
were not included in the captured output, so they are still needed for the
complete baseline.
