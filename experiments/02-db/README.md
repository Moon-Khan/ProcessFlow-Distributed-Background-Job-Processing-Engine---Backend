# Phase 2: Database bottlenecks

## Goal
Measure how unindexed claim aggregation and excessive database connections affect the API.

## Current endpoint
`GET /claims/summary?department=health` returns the total claim count and amount, plus count and amount grouped by
status. It intentionally has no department index and opens a new PostgreSQL client for each request, bypassing the
TypeORM pool.

`GET /claims/with-users?page=1&pageSize=50` loads a page of claims, then fetches each claim's user sequentially.
This intentionally issues one claims query plus one user query per returned claim (51 queries at the default page
size) to expose the N+1 query pattern. Set `DB_LOGGING=true` in `backend/.env` and restart the API to print SQL and
observe the query count. Use a smaller `pageSize` for an easier-to-read log, or a larger page size to increase the
workload (maximum 100).

## Before measuring
Write a prediction for the endpoint's latency and errors under concurrent load. Do not add a pool or index until the
naive behavior has been measured.
