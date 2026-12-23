# Phase 4 results: after (BullMQ queue + separate worker, `p04` @ 11ae896)

Measured 2026-12-23, same machine, same DB, same steps as [`before.md`](before.md). API: `npm start`; worker:
`npm run worker` (one process, BullMQ default `concurrency` = 1). "Done" = the email has arrived in MailHog.

## 1. One request at a time

| Run | HTTP status | HTTP response | Email in MailHog after |
|---|---|---|---|
| 1 | 202 | **10 ms** | 4.52 s |
| 2 | 202 | **3 ms** | 4.00 s |
| 3 | 202 | **3 ms** | 4.47 s |

The client gets its answer about **400× sooner** (4 s → 3–10 ms). The report itself still takes ~4 s, as before.

## 2. Concurrency

| Run | Client timeout | Result | HTTP latency p50 / max | All emails delivered | API CPU | API RSS | Event-loop max |
|---|---|---|---|---|---|---|---|
| c=10, 10 requests | 120 s | 10 × `202` | **45 / 48 ms** | 39.1 s | **0.6%** | **106 MB** | **12 ms** |
| c=10, 20 requests | 30 s | 20 × `202` | **13 / 38 ms** | 77.7 s | 0.5% | 94 MB | 15 ms |
| c=50, 50 requests | 30 s | **50 × `202`, 0 timeouts** | **75 / 96 ms** | 189.7 s | 0.5% | 94 MB | 24 ms |

## 3. `/health` while 10 reports run

| Condition | Requests in 15 s | Req/s avg | p50 / p97.5 / max |
|---|---|---|---|
| Idle | 207k | 13,769 | 0 / 1 / 9 ms |
| During c=10 reports | 151k | **10,089 (−27%)** | 0 / 2 / **11 ms** |

The remaining 27% drop is CPU competition on the same laptop (the worker process, Postgres and autocannon all share
4 cores), not the API being blocked: its event-loop max stayed at 11 ms.

## 4. MailHog down

| Outage | Response | Attempts | Final state | PDF files | DB rows | Emails |
|---|---|---|---|---|---|---|
| 2 s | `202` in 9 ms | 2 (1 failed, 1 completed) | `completed` | **1** | **1** | **1**, 4.9 s after the request |
| 5 s | `202` in 9 ms | 3 (all `ECONNREFUSED`) | `failed`, visible at `GET /reports/jobs/:id` | **1** | **1** | 0 |

The retries reused the saved snapshot: still one PDF and one row, never a second file. A 5 s outage is longer than
the whole retry budget, so the job failed. See notes.md.

## Measurement note
The first `mailhog-down` run gave 2 PDFs and 2 rows. It was contaminated: the `health` step had left 10 jobs running,
and the next cleanup deleted their Redis keys mid-job (worker log: `Missing key for job … moveToDelayed`). `run.sh` now
waits for the `health` step's jobs to finish. The table above is from clean re-runs.
