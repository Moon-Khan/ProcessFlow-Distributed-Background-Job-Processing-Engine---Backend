// Generates a claims CSV. Usage (from backend/):
//   node experiments/05-csv-import/generate-csv.mjs [rows=500000] [file=uploads/claims-500k.csv] [badEvery=1000]
// badEvery=1000 makes every 1000th row invalid; 0 means no bad rows. Needs the seeded users (ids 1..SEED_USERS).
import { once } from 'node:events';
import { createWriteStream, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const rows = Number(process.argv[2] ?? 500_000);
const file = process.argv[3] ?? 'uploads/claims-500k.csv';
const badEvery = Number(process.argv[4] ?? 1000);
const users = Number(process.env.SEED_USERS ?? 500);

const STATUSES = ['approved', 'rejected', 'pending'];
const DEPARTMENTS = ['health', 'auto', 'home', 'life', 'travel'];
// Real exports carry columns we don't need. These two are ignored by the import but bring 500k rows to ~100 MB.
const NOTE = 'Customer reported the incident by phone. Documents were received and checked by the claims team. '.repeat(2).slice(0, 135);
const START = Date.UTC(2026, 0, 1);

mkdirSync(path.dirname(file), { recursive: true });
const out = createWriteStream(file);
out.write('policy_number,user_id,amount,status,department,created_at,description\n');

for (let i = 1; i <= rows; i++) {
  const amount = badEvery && i % badEvery === 0 ? 'not-a-number' : (50 + ((i * 7919) % 495_000) / 100).toFixed(2);
  const createdAt = new Date(START + ((i * 61) % 31_000_000) * 1000).toISOString();
  const line = `POL-${String(i).padStart(8, '0')},${(i % users) + 1},${amount},${STATUSES[i % 3]},${DEPARTMENTS[i % 5]},${createdAt},"${NOTE}"\n`;
  if (!out.write(line)) await once(out, 'drain'); // wait for the disk instead of buffering everything
}
out.end();
await once(out, 'finish');
console.log(`${file}: ${rows} rows, ${(statSync(file).size / 1024 / 1024).toFixed(1)} MB`);
