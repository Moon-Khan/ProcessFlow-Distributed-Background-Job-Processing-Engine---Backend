#!/usr/bin/env bash
# Phase 4 load tests: synchronous POST /reports (main) vs BullMQ queue + worker (p04).
# Prereqs: docker compose up -d; DB migrated + seeded; API built and started (npm run build && npm start),
# and for the queue version also the worker (npm run worker).
# Run from backend/:  bash experiments/04-queue/run.sh <step>
# "Done" = the report email has arrived in MailHog, so both versions are measured the same way.
set -euo pipefail

URL=${URL:-http://localhost:3000}
MAILHOG=${MAILHOG:-http://localhost:8025}
BODY=${BODY:-'{"userId":1,"department":"health"}'}
DB="docker exec processflow-postgres-1 psql -U processflow -d processflow -tAc"

curl -sf "$URL/health" > /dev/null || { echo "API not reachable at $URL"; exit 1; }

now_ms() { date +%s%3N; }
mail_count() { curl -s "$MAILHOG/api/v2/messages?limit=1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).total))'; }

# wait_mail <expected> <timeout s>: prints seconds from $T0 until MailHog holds <expected> messages
wait_mail() {
  local deadline=$(( $(date +%s) + $2 ))
  while (( $(mail_count) < $1 )); do
    (( $(date +%s) > deadline )) && { echo "TIMEOUT: only $(mail_count)/$1 emails after $2 s"; return 0; }
    sleep 0.5
  done
  echo "all $1 emails delivered $(( ($(now_ms) - T0) ))ms after the first request"
}

cleanup() {
  rm -f reports/*.pdf
  $DB "TRUNCATE reports RESTART IDENTITY;" > /dev/null
  curl -s -X DELETE "$MAILHOG/api/v1/messages"
  docker exec processflow-redis-1 redis-cli --scan --pattern 'bull:report-generation:*' | xargs -r docker exec -i processflow-redis-1 redis-cli del > /dev/null || true
}

# load <connections> <total requests> <client timeout s>
load() {
  cleanup
  curl -s "$URL/metrics" > /dev/null # reset the metrics window
  T0=$(now_ms)
  npx autocannon -c "$1" -a "$2" -t "$3" -m POST -H 'Content-Type: application/json' -b "$BODY" "$URL/reports"
  echo "--- HTTP phase took $(( $(now_ms) - T0 ))ms ---"
  wait_mail "$2" 400
  echo "--- /metrics ---"; curl -s "$URL/metrics"; echo
}

case "${1:-}" in
  single) # 3 requests one at a time: HTTP response time and time until the email arrives
    for i in 1 2 3; do
      cleanup; T0=$(now_ms)
      curl -s -X POST "$URL/reports" -H 'Content-Type: application/json' -d "$BODY" \
        -o /tmp/p04-report.json -w "HTTP %{http_code}  response %{time_total}s  "
      wait_mail 1 120
    done ;;
  c10)       load 10 10 120 ;;
  c10-short) load 10 20 30 ;;
  c50)       load 50 50 30 ;;
  health) # /health idle, then /health while c10 reports run (started here in the background)
    echo "=== /health idle ==="
    npx autocannon -c 10 -d 15 "$URL/health" 2>&1 | tail -n 14
    cleanup; T0=$(now_ms)
    npx autocannon -c 10 -a 10 -t 120 -m POST -H 'Content-Type: application/json' -b "$BODY" "$URL/reports" > /dev/null 2>&1 &
    sleep 1
    echo "=== /health during c10 reports ==="
    npx autocannon -c 10 -d 15 -t 60 "$URL/health" 2>&1 | tail -n 14
    wait
    wait_mail 10 400 ;; # let queued jobs finish so the next step's cleanup doesn't delete keys of running jobs
  mailhog-down) # MailHog stopped for DOWN_S (default 5) s around one report, then restarted
    cleanup
    docker compose stop mailhog > /dev/null 2>&1
    T0=$(now_ms)
    curl -s -X POST "$URL/reports" -H 'Content-Type: application/json' -d "$BODY" -w "\nHTTP %{http_code}  response %{time_total}s\n" || true
    sleep "${DOWN_S:-5}"
    docker compose start mailhog > /dev/null 2>&1; sleep 2
    wait_mail 1 60
    echo "PDF files: $(ls reports | wc -l)   DB rows: $($DB 'SELECT count(*) FROM reports;')   emails: $(mail_count)" ;;
  cleanup) cleanup; echo "cleaned" ;;
  *) echo "usage: run.sh single | c10 | c10-short | c50 | health | mailhog-down | cleanup"; exit 1 ;;
esac
