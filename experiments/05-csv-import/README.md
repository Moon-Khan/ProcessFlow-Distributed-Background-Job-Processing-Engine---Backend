# Phase 5: import a large claims CSV

## Problem
Results: [`before.md`](before.md) (naive, commit 3433886) and [`after.md`](after.md) (streaming + batches).

Staff import big claim files (500,000 rows, ~100 MB). The naive import (commit 3433886):
1. reads the whole file into memory,
2. keeps every parsed row in memory at the same time,
3. saves rows one by one with `repository.save()`,
4. stops at the first bad row, leaving the rows before it in the database.

The queue from Phase 4 doesn't solve this: it only moves the work, and the crash, from the API to a worker.

## Hypothesis
- With a 256 MB limit, the worker runs out of memory before it saves the first row.
- Without the limit it finishes, but slowly: every row is its own transaction and its own round trips to Postgres.

## Prediction (fill in before measuring)
- Peak memory without a limit: ___ MB
- Rows/sec: ___
- Time for 500k rows (from rows/sec): ___

## How to run
```bash
npm run build
npm run csv:generate                                       # 500k rows, every 1000th is bad (500 bad rows)
npm run csv:generate -- 10000 uploads/claims-10k.csv 0     # 10k valid rows, to measure rows/sec

npm start                      # terminal 1: API
npm run worker:import          # terminal 2: import worker, no limit
npm run worker:import:256m     #   or: the same worker with a 256 MB heap limit

curl -X POST localhost:3000/claims/imports -H 'Content-Type: text/csv' -T uploads/claims-500k.csv
curl localhost:3000/claims/imports/<jobId>
```
With the naive version, the file with bad rows stops at row 1000, so use `claims-10k.csv` to measure rows/sec. A 2,000-row smoke test saved
105 rows/s, so importing all 500k rows this way would take over an hour.

The 256 MB limit is Node's heap limit (`--max-old-space-size`), not a container limit: total process memory (RSS) can
be higher, because the file buffer lives outside the heap. Restart the worker before each run: peak RSS is counted
since the process started.

The seed creates claims 1..100000, so `DELETE FROM claims WHERE id > 100000;` removes imported rows between runs.
Imported claims also change `/claims/summary` and make reports bigger, so clean up before re-running older experiments.
