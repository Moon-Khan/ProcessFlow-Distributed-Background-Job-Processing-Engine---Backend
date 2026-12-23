# Phase 4 results: before (synchronous `POST /reports`, `main` @ 9e32fed)

Measured 2026-12-23 with [`run.sh`](run.sh). `main` built with `tsc` and run with `node dist/server.js` (the build, not
`dev`). This is the Phase 3 state: the PDF renders in a Piscina worker thread, but the HTTP request still waits for query,
PDF, email and save.

## Setup
- Intel Core i5-10310U (4 cores / 8 threads), 30 GB RAM, Linux, Docker Engine (Postgres 17, Redis 7, MailHog)
- Node 24.22.2, autocannon 8.0.0, `DB_POOL_MAX=10`, `LOG_REQUESTS=false`
- Fresh DB: 500 users, 100,000 claims. Every request: `{"userId":1,"department":"health"}` = **19,926 claims**
- Load generator, API, DB and MailHog all on the same laptop
- "Done" = the email has arrived in MailHog

**These numbers are not comparable with Phase 1's `before.md`, which was measured on a different machine
(i7-8650U, Windows).** Compare only `before.md` with `after.md` in this folder.

## 1. One request at a time

| Run | HTTP status | HTTP response | Email in MailHog after |
|---|---|---|---|
| 1 | 201 | 4.41 s | 4.48 s |
| 2 | 201 | 4.12 s | 3.47 s* |
| 3 | 201 | 3.88 s | 3.95 s |

\* This value is lower than the response time, which can't happen. One manual re-check gave 3,656 ms from curl and
3,665 ms on the wall clock, so treat run 2's email number as a measurement glitch.

## 2. Concurrency

| Run | Client timeout | Result | HTTP latency p50 / max | All emails delivered | API CPU | API RSS | Event-loop max |
|---|---|---|---|---|---|---|---|
| c=10, 10 requests | 120 s | 10 × `201` | 19.8 / 21.8 s | **22.6 s** | 251% | 1,394 MB | 937 ms |
| c=10, 20 requests | 30 s | 20 × `201` | 18.7 / 25.0 s | **42.6 s** | 267% | 1,812 MB | 954 ms |
| c=50, 50 requests | 30 s | **50 / 50 client timeouts** | - | **104.2 s** | 271% | 1,102 MB | 2,607 ms |

c=50: the DB pool peaked at 10 connections with **40 queries waiting**. The server kept working for ~74 s after every
client had given up, and the 50 emails still went out: users got reports for requests that had shown them an error.

## 3. `/health` while 10 reports run

| Condition | Requests in 15 s | Req/s avg | p50 / p97.5 / max |
|---|---|---|---|
| Idle | 209k | 13,957 | 0 / 1 / 10 ms |
| During c=10 reports | 29k | **1,900 (−86%)** | 4 / 11 / **1,305 ms** |

## 4. MailHog down

| PDF files | DB rows | Emails | Response |
|---|---|---|---|
| **1** | **0** | 0 | **`500` after 2.06 s** |

The full PDF was rendered, then the request failed on `ECONNREFUSED`: an orphan file, no DB row, no email, and nothing
retries it. The user has to submit again.
