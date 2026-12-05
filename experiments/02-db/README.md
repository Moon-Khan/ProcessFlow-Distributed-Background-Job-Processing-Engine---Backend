# Phase 2: Database bottlenecks

## Goal
Measure how unindexed claim aggregation and excessive database connections affect the API.

## Current endpoint
`GET /claims/summary?department=health` returns the total claim count and amount, plus count and amount grouped by
status. In the measured before version it had no department index and opened a new PostgreSQL client for each
request, bypassing the TypeORM pool.

The measured before version of `GET /claims/with-users?page=1&pageSize=50` loaded a page of claims, then fetched
each claim's user sequentially (51 queries at the default page size), exposing the N+1 query pattern.

Current fix implementation: summary aggregation uses the shared TypeORM pool, a `(department, status)` index is
added by migration, and the claims/user endpoint loads the relation with a join. Set `DB_LOGGING=true` in
`backend/.env` and restart the API to inspect the generated SQL. Compare against the saved before results using the
same workload and query plan.

## Before measuring
Write a prediction for the endpoint's latency and errors under concurrent load. Do not add a pool or index until the
naive behavior has been measured.
