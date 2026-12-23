# ProcessFlow: Reliable Background Job Processing (Backend)

ProcessFlow is a self-hosted document and data processing service, built to explore how backend systems handle expensive workloads, temporary failures, duplicate requests and sudden traffic spikes.

**Business scenario:** *SecureLife Insurance* processes thousands of claims. Managers generate large PDF reports, staff import big CSV files, and emails must arrive even when the mail server has a bad minute. Nobody should have to sit and wait for an HTTP request to finish.

## How this project is built

Nothing is added "just in case". Every piece of architecture (a pool, a cache, a queue, a retry policy) has to earn its place by fixing a problem that was first reproduced and measured.

Each problem goes through the same loop:

1. **Build the naive version.** The simplest code that works, written on purpose without the fix.
2. **Break it.** Push it with load (autocannon / k6) or a failure: a slow query, the mail server going down, a worker crash.
3. **Measure.** Record real numbers: latency, throughput, errors, memory, event-loop delay, DB pool usage (`GET /metrics`).
4. **Find the bottleneck.** Explain *why* it broke, using those numbers.
5. **Apply one fix.** Only one change at a time, so its effect is clear.
6. **Re-run the same test.** Compare before and after, and write down what the fix did *not* solve, because that is usually the next problem.

Every experiment is kept in `experiments/NN-name/`:

| File | Contents |
|---|---|
| `README.md` | The problem and the hypothesis: what the fix should change |
| `run.sh` | The exact test, so anyone can reproduce it |
| `before.md` | Measured results of the naive version |
| `after.md` | Measured results after the fix, same machine and same steps |
| `notes.md` | Why it changed, which code is responsible, and new trade-offs |

Only measured numbers are published. Nothing is estimated or invented.

### Problems worked through

| Problem reproduced | Fix |
|---|---|
| Baseline: no idea how the system behaves | Docker Compose, TypeORM, seed data, `/metrics` |
| PDF generation blocks the API | PDF rendering in worker threads (Piscina) |
| DB connection exhaustion, full scans, N+1 queries | Connection pool, index, joins |
| Repeated expensive reads | Redis cache-aside |
| Long work tied to the HTTP request | BullMQ queue + separate worker process |
| Big CSV import runs out of memory | Streaming + batched inserts |
| Traffic spike, growing backlog | Worker concurrency tuning, horizontal workers |
| Mail server outage | Retries, exponential backoff, dead-letter queue, replay |
| Worker crash mid-job | Stalled-job recovery, idempotent workers |
| Double submissions | Idempotency keys + unique constraints |
| One user floods the system | Rate limiting, per-user caps |
| Clients polling for job status | WebSockets + pub/sub |
| Hard to see what is happening | Metrics dashboards |

## Stack

Node.js + TypeScript, Express, PostgreSQL + TypeORM, BullMQ + Redis, PDFKit, Nodemailer + MailHog, k6 / autocannon, Docker Compose.

## Getting started

Requires Node 24+ and Docker (running).

```bash
npm ci
cp .env.example .env
npm run db:up            # Postgres :5433, Redis :6379, MailHog :1025 (UI: http://localhost:8025)
npm run migration:run
npm run seed             # 500 users + 100,000 claims (SEED_USERS / SEED_CLAIMS)
npm run dev              # API on http://localhost:3000
npm run worker:dev       # report worker (second terminal)
```

| Script | What it does |
|---|---|
| `npm run dev` | API with hot reload (tsx) |
| `npm run worker:dev` | Report worker with hot reload: processes queued report jobs |
| `npm run build` / `npm start` / `npm run worker` | Compile to `dist/` and run the API / worker from the build (use these for benchmarks) |
| `npm run db:up` / `db:down` / `db:reset` | Start / stop / wipe and re-migrate the local DB |
| `npm run migration:generate -- src/db/migrations/<Name>` | Generate a migration from entity changes |
| `npm run migration:run` / `migration:revert` / `migration:show` | Apply / undo last / list migrations |
| `npm run seed` | Wipe and regenerate synthetic users + claims (size from `SEED_USERS`, `SEED_CLAIMS`) |
| `npm run loadtest:baseline` | Baseline load test (API must be running) |
| `npm run loadtest:sync -- <step>` | Load tests for the synchronous report experiment |
| `npm run loadtest:queue -- <step>` | Load tests for the queue experiment (API + worker running): `single`, `c10`, `c10-short`, `c50`, `health`, `mailhog-down` |

## Reports API

```bash
# Queue a report: returns immediately with a job ID
curl -X POST localhost:3000/reports -H 'Content-Type: application/json' \
  -d '{"userId":1,"department":"health"}'
# -> 202 {"jobId":"…","status":"queued","statusUrl":"/reports/jobs/…"}

# Poll the job: queued | active | completed (with result) | failed (with error)
curl localhost:3000/reports/jobs/<jobId>
```

The worker builds the PDF, emails it as an attachment (see MailHog at http://localhost:8025) and saves a `reports` row. A failed job gets up to 3 attempts in total, with exponential backoff between them. A retry reuses the saved PDF and email, so it never creates a second file or row.

`GET /metrics` returns event-loop delay, CPU %, memory, DB pool peaks and per-route timings since the previous call.

## Docs

- The learning plan, progress log and setup notes are kept outside this repo (in the local workspace `docs/` folder), so they are not published here.

Frontend (React dashboard) lives in a separate repository: [ProcessFlow Frontend](https://github.com/Moon-Khan/ProcessFlow-Distributed-Background-Job-Processing-Engine---Frontend).
