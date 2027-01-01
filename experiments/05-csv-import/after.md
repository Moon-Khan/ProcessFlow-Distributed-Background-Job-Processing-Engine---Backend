# Phase 5 results: after (streaming + batches)

Measured 2027-01-01 on the same machine as [`before.md`](before.md). The first table shows the first run of each test; repeats are below it.
The worker reads the file as a stream and saves 1000 file rows per transaction.

## Before and after

| Test | Before | After |
|---|---|---|
| 10k valid rows | 42.6 s, 235 rows/s | **2.6 s, 3,845 rows/s** |
| 10k valid rows: Postgres commits | about 10,000 | 18 |
| 10k valid rows: peak process memory | 212 MB | 119 MB |
| 500k rows, 500 bad, 256 MB container | OOM-killed, 0 rows saved | **completed in 119 s**: 499,500 saved, 500 in the error file |
| 500k rows: peak process memory | 520 MB (no limit) | **116 MB** (256 MB container) |

In the 500k run, memory stayed at 109-112 MB from row 50,000 to row 500,000.

## Repeat runs
Old version (commit 3433886) and new version run alternately on the same 10k file, then the 500k container test again.

| Test | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| 10k rows, before | 42.6 s, 235 rows/s | 39.1 s, 256 rows/s | 43.7 s, 229 rows/s |
| 10k rows, after | 2.6 s, 3,845 rows/s | 1.7 s, 6,028 rows/s | 1.7 s, 6,020 rows/s |
| 500k rows in 256 MB, after | 119 s, 4,186 rows/s | 65 s, 7,734 rows/s | - |

The new version is **16-26x faster**. Its speed varies between runs (cause not investigated), but peak memory doesn't:
119-120 MB for 10k rows and 116 MB for 500k rows every time.

## Batch size (50k valid rows, two runs each, empty `claims` table)

| Batch size | Rows/s | Peak memory |
|---|---|---|
| 100 | 3,653 / 3,588 | 130 / 131 MB |
| **1000** (default) | 4,587 / 5,336 | 135 / 133 MB |
| 5000 | 5,189 / 6,331 | 227 / 227 MB |

5000 is somewhat faster but needs about 90 MB more, which is close to a 256 MB limit. 1000 stays the default
(`IMPORT_BATCH_SIZE`).

## Crash test
Killed the worker at 30% of a 50k-row file (50 bad rows), then started it again.
- 14,985 rows were saved at the kill. The second run continued after row 15,000.
- Final result: 49,950 saved, 50 in the error file, no duplicates.
- It took 69 s from restart to finished, and only 7 s of that was importing. The rest was mostly BullMQ noticing the
  stalled job (Phase 8).

## Limits that remain
- Uploading the same file twice creates two jobs and duplicate claims (Phase 9).
- Broken quoting (for example a missing closing quote) fails the import. Batches saved before it stay in the database.
- Error files are never deleted.
