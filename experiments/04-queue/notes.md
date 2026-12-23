# Phase 4 notes: what the queue fixed, what it didn't, and which code does it

## Side by side (same machine, same data, 2026-12-23)

| | Before (sync) | After (queue) |
|---|---|---|
| HTTP response, 1 request | 3.9–4.4 s | **3–10 ms** |
| HTTP p50, c=10 | 19.8 s | **45 ms** |
| c=50 with 30 s client timeout | **50/50 timeouts** | **50/50 accepted**, max 96 ms |
| API RSS under c=10 / c=20 | 1.4 / 1.8 GB | **~100 MB** |
| API event-loop max under load | 0.9–2.6 s | **12–24 ms** |
| `/health` during reports | 1,900 req/s, max 1.3 s | **10,089 req/s, max 11 ms** |
| MailHog down | `500`, orphan PDF, report lost | `202`, retried, **1 PDF / 1 row / 1 email** (2 s outage) |
| Time until all 10 / 20 / 50 emails are sent | **22.6 / 42.6 / 104 s** | 39.1 / 77.7 / 190 s (**slower**) |

## Which code is responsible

1. **The request stopped doing the work.** [`reports.controller.ts`](../../src/controllers/reports.controller.ts)
   `createReport` now only validates, checks the user (`getUserOrFail`, so an unknown user still gets a `404`), calls
   `enqueueReport` and returns `202` with `statusUrl`. Adding a job to Redis takes milliseconds, so the response time
   no longer depends on how large or slow a report is. This one change explains the 4 s → 3 ms result, the 0 timeouts
   at c=50, and the API's flat CPU and memory.

2. **The work moved to another process.** [`report-worker.ts`](../../src/report-worker.ts) is a separate Node process
   (`npm run worker`) running a BullMQ `Worker`. PDF rendering, email and DB writes now use *its* CPU, memory and event
   loop. The API's event loop stays free, which is why `/health` kept responding (max 11 ms instead of 1.3 s).
   In production the two would also scale separately: more workers for more reports, without touching the API.

3. **The queue holds the work durably.** [`report.queue.ts`](../../src/queues/report.queue.ts) stores jobs in Redis
   with `attempts: 3`, `backoff: exponential 1 s, jitter 0.5`. A job outlives a crash or an email failure and can be
   retried, instead of becoming a `500` the user has to resubmit. `removeOnComplete` / `removeOnFail` keep results
   around so the client can poll `GET /reports/jobs/:jobId` (`getReportJobStatus`).

4. **Retries are idempotent.** [`reports.service.ts`](../../src/services/reports.service.ts) `generateReport(data, jobId)`:
   - First attempt: query → totals → PDF, then `saveReportSnapshot` writes **one** `reports` row keyed by `job_id`
     (unique index, `INSERT … ON CONFLICT DO NOTHING`) with the totals, PDF info and the finished email in `job_snapshot`.
   - Later attempts find that row and skip straight to `sendEmail(snapshot.emailMessage)`.

   Result measured above: a retry after an email failure creates no second PDF and no second row. Before, the same
   failure left an orphan PDF and no row. Retries are also cheap: no query and no PDF, only the email.

5. **Permanent failures stop retrying.** `report-worker.ts` throws BullMQ's `UnrecoverableError` for a missing user
   (`NotFoundError`), a missing job ID or an unknown job type. Retrying those can never succeed.

## What it did *not* fix (measured, not guessed)

- **Total throughput got worse, by about 1.8×.** Before, 10 concurrent requests ran their PDFs in parallel in the Piscina
  thread pool, and all were done in 22.6 s. The worker runs with BullMQ's default **`concurrency: 1`**, so jobs run one at
  a time at ~3.9 s each: 10 → 39 s, 50 → 190 s. The queue made the API fast; it did not make reports finish faster.
  Next lever: `new Worker(..., { concurrency: N })`, or more worker processes, sized to the machine's cores.
- **The retry budget is short.** With 3 attempts and 1 s → 2 s backoff, and retries that skip the PDF step, the whole
  budget is about 3–4 s. A 2 s email outage recovered; a 5 s one ended `failed`. Real providers go down for minutes.
  More attempts or a longer backoff would cover that.
- **A crash right after `sendEmail` can still send twice.** If the worker dies after SMTP accepts the email but before
  BullMQ marks the job complete, the retry sends it again. SMTP/MailHog has no idempotency key, so the snapshot
  guarantees the *same* email but not *one* email. (Not tested here; this follows from the code.)
- **Reports are not faster for the user.** The email still arrives ~4–4.5 s after the request, as before. Waiting time
  moved out of the HTTP connection into the queue.

## Takeaway
A queue separates **accepting** work from **doing** it. Accepting became cheap, reliable and independent of load.
Doing is still limited by the worker's capacity, and that is now a separate setting you can tune: the next thing to
measure.
