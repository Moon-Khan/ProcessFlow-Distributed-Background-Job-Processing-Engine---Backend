# Phase 1 results: after PDF worker-thread offload

Measured 2026-12-04 from user-provided output. The API was started with `npm start`; the default test body targets
`department: "health"`. The original baseline used 20,257 claims and a 442-page / 1.2 MB PDF. The machine and seed
size were not re-confirmed for these runs, so comparisons are indicative rather than a controlled benchmark.

## 1. Single requests

Three sequential requests; per-request timings are from the API response.

| Run | Total | query | totals | pdf | email | save |
|---|---:|---:|---:|---:|---:|---:|
| Before 1 | 8.31 s | 198 ms | 32 ms | 2,369 ms | 5,670 ms | 13 ms |
| Before 2 | 7.28 s | 178 ms | 35 ms | 2,512 ms | 4,540 ms | 12 ms |
| Before 3 | 7.38 s | 139 ms | 40 ms | 2,401 ms | 4,773 ms | 14 ms |
| After 1 | 9.97 s | 345 ms | 28 ms | 2,987 ms | 6,410 ms | 44 ms |
| After 2 | 9.11 s | 357 ms | 73 ms | 3,185 ms | 5,471 ms | 9 ms |
| After 3 | 9.27 s | 234 ms | 25 ms | 3,385 ms | 5,593 ms | 19 ms |

After averages: total **9.45 s**, PDF **3.19 s**, email **5.82 s**. The worker-thread version did not make one report
faster; the PDF timing now includes preparing the worker input and waiting for worker capacity, as well as PDF work.

## 2. Ten concurrent reports

| Run | Completed | Batch time | Throughput | Latency p50 / avg / max | Event-loop max | CPU | RSS |
|---|---:|---:|---:|---:|---:|---:|---:|
| Before, reports only | 10/10 | 89 s | 0.11/s | 86.5 / - / 88.5 s | 29.2 s | 44% | 564 MB |
| After, reports only | 10/10 | 61.16 s | 0.16/s | 58.87 / 58.03 / 61.03 s | 1.90 s | 125.3% | 556.7 MB |
| After, with health traffic in metrics window | 10/10 | 58.98 s | 0.17/s | 54.18 / 51.42 / 58.60 s | 2.30 s | 151.5% | 481.4 MB |

The isolated c10 run completed about **31% sooner** than baseline, with about **45% higher throughput**. Its event-loop
maximum was about **93% lower**. CPU usage above 100% is expected here: the metrics report CPU as a percentage of one
core, and the worker threads can use multiple cores. The second c10 run also recorded 51,240 successful `/health`
responses during its 62.3-second metrics window.

## 3. `/health` load

| Condition | Requests | Req/s avg | Latency p50 / p97.5 / p99 / max |
|---|---:|---:|---:|
| Before, idle | 91k / 15 s | 6,058 | 1 / 4 / - / 60 ms |
| Before, during c10 | 0 / 15 s | 0 | No responses |
| After, idle | 125k / 15.06 s | 8,348.6 | 0 / 2 / 4 / 265 ms |
| After, during reported c10 overlap | 29k / 15.26 s | 1,924.34 | 3 / 17 / 28 / 256 ms |

The after run shows `/health` continuing to respond during report load instead of returning zero responses. It handled
about 1.9k requests/s in that active test, versus about 8.3k/s idle. The active health autocannon count (29k) and the
c10 metrics count (51,240) cover different observed windows and do not reconcile exactly; repeat the paired test if
precise overlap counts are needed.

## 4. 30-second client timeout (`c10-short`)

| Run | Completed / timed out | Batch duration | Event-loop max | CPU | RSS |
|---|---:|---:|---:|---:|---:|
| Before | 0/20 completed; 20 timed out | - | 36.8 s | 82% | 1,104 MB |
| After | 1/20 completed; 19 timed out | 62.38 s | 10.20 s | 248.6% | 1,350.2 MB |

The client-timeout issue remains: **19 of 20 requests timed out**. The server continued processing after clients timed
out, and memory was higher in this run than in the baseline. The timing middleware records on response `finish`, so
the `/metrics` route count shows only the one request that completed before the client timeout.

## Summary and remaining measurements

- Worker threads improved concurrent report throughput and substantially reduced the maximum event-loop delay in c10.
- A single report was slower in these runs; email and worker handoff/queueing still contribute to request time.
- Worker threads do not decouple the HTTP request or cancel work after a client disconnects. The planned queue-based
  design in Phase 4 addresses request/response coupling.
- `c50` and `mailhog-down` have not been re-run after the worker change. Do not infer their outcomes from these tests.
