# ProcessFlow: Reliable Background Job Processing (Backend)

ProcessFlow is a self-hosted document and data processing service, built to explore how backend systems handle expensive workloads, temporary failures, duplicate requests and sudden traffic spikes.

**Business scenario:** *SecureLife Insurance* processes thousands of claims. Managers generate large PDF reports, staff import big CSV files, and emails must arrive even when the mail server has a bad minute. Nobody should have to sit and wait for an HTTP request to finish.

## How this project is built

Every architectural piece is added **only after a measured problem proves it's needed**:

> build the naive version -> break it under load or failure -> measure -> find the bottleneck -> apply one fix -> re-run the same test

| Phase | Problem reproduced | Fix introduced | Status |
|---|---|---|---|
| 0 | Baseline setup | Docker Compose, TypeORM, seed data, metrics | ✅ |
| 1 | PDF generation blocks the API | PDF rendering in Piscina worker threads | ✅ |
| 2 | DB connection exhaustion, full scans, N+1 | Connection pool, index, joins | ✅ |
| 3 | Repeated expensive reads | Redis cache-aside | ✅ |
| 4 | Long work tied to the request | BullMQ queues + separate workers | 🚧 measured, PR pending |
| 5 | Big CSV -> out of memory | Streaming + batched inserts | ⏳ |
| 6 | Traffic spike, growing backlog | Concurrency tuning, horizontal workers | ⏳ |
| 7 | Mail server outage | Retries, exponential backoff, DLQ, replay | ⏳ |
| 8 | Worker crash mid-job | Stalled-job recovery, idempotent workers | ⏳ |
| 9 | Double submissions | Idempotency keys + unique constraints | ⏳ |
| 10 | One user floods the system | Rate limiting, per-user caps | ⏳ |
| 11 | Polling overload | WebSockets + pub/sub | ⏳ |
| 12 | Observability + write-up | Metrics dashboards, final results | ⏳ |

✅ merged into `main` · 🚧 in progress · ⏳ not started

Every number published here is measured. Each phase has its hypothesis, before/after results and notes in `experiments/NN-name/`.

### Latest result: Phase 4 (queue + worker)

Same machine and data for both runs: 100k claims, ~20k claims per report. Full details in [`experiments/04-queue/`](experiments/04-queue/).

| | Before (sync request) | After (queue) |
|---|---|---|
| `POST /reports` response | 3.9–4.4 s | **3–10 ms** (`202 Accepted`) |
| 50 concurrent, 30 s client timeout | 50/50 timed out | **50/50 accepted** |
| API memory under load | 1.4–1.8 GB | **~100 MB** |
| `/health` during reports | 1,900 req/s, worst 1.3 s | **10,089 req/s, worst 11 ms** |
| Mail server down for 2 s | `500`, report lost | retried, delivered once |
| Time to deliver 10 reports | **22.6 s** | 39.1 s (worker runs 1 job at a time) |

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
| `npm run loadtest:baseline` | Phase 0 baseline load test (API must be running) |
| `npm run loadtest:sync -- <step>` | Phase 1 synchronous-report load tests |
| `npm run loadtest:queue -- <step>` | Phase 4 queue load tests (API + worker running): `single`, `c10`, `c10-short`, `c50`, `health`, `mailhog-down` |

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
