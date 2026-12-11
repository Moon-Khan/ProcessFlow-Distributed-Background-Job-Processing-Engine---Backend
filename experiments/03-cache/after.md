# Phase 3: Redis cache result

## Cache behavior checks

The summary key was cleared before the first request. Redis returned `(integer) 0`,
which means the key did not exist before the test.

| Request | Result |
|---|---:|
| First request after clearing cache | 371.7 ms |
| Redis TTL after first request | 20 s remaining when checked |
| Second request from cache | 20.6 ms |
| TTL after second request | 3 s remaining when checked |
| TTL after waiting 31 seconds | `-2`, key absent |
| Request after expiry | Rebuilt the key with a 30-second TTL |

The first request was a cache miss and queried PostgreSQL. The second request was
a cache hit. After expiry, the next request queried PostgreSQL again and repopulated
Redis.

## Cached load test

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

| Metric | Before cache | After cache |
|---|---:|---:|
| Connections | 500 | 500 |
| Actual average rate | 217.09 req/s | 2,778.09 req/s |
| Total requests | 13,025 | 166,657 |
| Average latency | 2,276.56 ms | 180.48 ms |
| Median latency | 2,273 ms | 153 ms |
| p97.5 latency | 3,481 ms | 390 ms |
| Maximum latency | 3,835 ms | 6,749 ms |
| Errors | 0 | 0 |
| HTTP 200 responses | 13,025 | 166,657 |

The cached run exceeded the requested 500 req/s and reached about 2,778 req/s.
This means the comparison shows the cache greatly increased capacity, though the
actual offered rate was not held at exactly 500 req/s by the load test. The maximum
latency was a single large outlier, so the p97.5 value better represents the normal
tail.

## Cached run with PostgreSQL stats

The cache was warmed once before this 60-second run. The cache TTL remained 30
seconds, so the key expired during the test.

| Metric | Result |
|---|---:|
| Actual average rate | 1,045.67 req/s |
| Total requests | 62,740 |
| Average latency | 483.69 ms |
| Median latency | 353 ms |
| p97.5 latency | 1,036 ms |
| p99 latency | 4,966 ms |
| Maximum latency | 14,808 ms |
| Errors | 0 |
| PostgreSQL average CPU | 64.72% |
| PostgreSQL maximum CPU | 785.05% |
| PostgreSQL average memory | 0.41% |
| PostgreSQL maximum memory | 0.63% |

The high p99 and maximum latency, together with the CPU spike, indicate a cache
stampede when the 30-second key expired. Many requests missed Redis at the same
time and queried PostgreSQL together. This is the next problem to fix with a Redis
lock or early refresh.
