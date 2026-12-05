# Phase 1 learning notes: why worker threads helped

## Before: one JavaScript thread did the PDF work

Node's main thread ran the CPU-heavy PDF definition and PDFKit drawing loops synchronously. While that JavaScript was
running, Node could not run other request handlers on that thread. Concurrent report requests therefore waited behind
PDF work, and even a small `/health` handler could not run. `async`/`await` helps while waiting for I/O; it does not
make CPU-bound JavaScript run in parallel.

## Change: move PDF CPU work to Piscina workers

The API submits plain report data to Piscina and awaits its promise. Piscina assigns the task to an available worker
thread or queues it. The worker builds the PDF definition, renders the PDF, and returns its file path and metadata.
While a worker is doing CPU work, the API's main thread can schedule HTTP requests and I/O callbacks.

The worker pool can use multiple CPU cores, so independent PDFs can render in parallel. This can raise **throughput**
(completed reports per second) under concurrent load. It doesn't make the PDF algorithm do less work, so one report
doesn't necessarily finish faster. The worker limit also means requests can still queue.

## What the measurements showed

- c10: 10 reports in **61.16 s / about 0.16 reports/s**, versus **89 s / about 0.11 reports/s** before (roughly 45%
  higher throughput).
- Event-loop maximum in c10: **1.90 s**, versus **29.2 s** before. It was greatly reduced, not eliminated.
- `/health` returned requests during the reported worker c10 run; the old baseline returned zero in its 15-second
  under-load test. The exact after-test counts cover different windows, so don't treat them as a precise paired rate.
- A single report averaged **9.45 s** after versus **7.66 s** before. Worker threads improve parallelism, not single-job
  speed; handoff and worker scheduling add cost.

## What remains

- The HTTP request still waits for PDF generation, email, and the database save. With a 30-second client timeout,
  **19 of 20** requests still timed out; the server continued working after clients disconnected.
- Email is still slow (about **5.8 s** on average in these single runs), and an email failure can still fail the request.
- Memory reached **1.35 GB** in c10-short versus **1.10 GB** in the old run. Queued requests retain claim data, and
  worker handoff can require additional copies.
- Phase 1 still needs the `c50` and `mailhog-down` after-tests. Phase 4 is where the plan moves work behind a durable
  queue, returns `202 Accepted` with a job ID, and separates PDF and email jobs from the HTTP request.
