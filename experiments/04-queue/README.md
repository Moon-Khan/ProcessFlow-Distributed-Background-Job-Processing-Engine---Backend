# Phase 4: move report generation behind a durable queue

## Problem (carried over from Phase 1)
`POST /reports` did all the work inside the HTTP request: query → totals → PDF → email → save. Even after the PDF moved
to a worker thread (Phase 1 fix), the client still waited for the whole report, a client timeout failed the request while
the server kept working, and one failing dependency (MailHog down) threw away the finished PDF.

## Change
- `POST /reports` validates the input, checks the user exists, puts a job in a BullMQ queue (Redis), and returns
  `202 Accepted` with a `jobId` and `statusUrl`.
- A separate worker process (`npm run worker`) takes jobs from the queue and does the report work.
- `GET /reports/jobs/:jobId` lets the client poll for `queued | active | completed | failed`.
- Failed jobs retry (3 attempts, exponential backoff from 1 s with jitter). Retries are idempotent: the job's PDF and
  email are saved once (`reports.job_id` unique, `reports.job_snapshot`) and reused by every attempt.

## Hypothesis
- HTTP response time drops from seconds to tens of milliseconds, independent of report size and concurrency.
- Client timeouts stop failing requests, because nothing slow happens inside the request any more.
- The API process stays light (CPU, memory, event loop), so `/health` keeps working during report load.
- A short email outage no longer loses the report: the job retries and the email still arrives, without a second PDF.
- Total time to *finish* all reports will not improve, because the same work is still done on the same machine.

No written prediction from the user was recorded before this run.

## How to run
See [`run.sh`](run.sh). Results: [`before.md`](before.md) (main, synchronous), [`after.md`](after.md) (p04, queue),
[`notes.md`](notes.md) (what changed and why).
