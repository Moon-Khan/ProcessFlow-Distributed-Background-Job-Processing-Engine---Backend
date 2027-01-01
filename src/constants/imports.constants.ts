// Columns an import file must have. Extra columns are allowed and ignored.
export const IMPORT_COLUMNS = ['user_id', 'amount', 'status', 'department', 'created_at'] as const;

// Largest value that fits claims.amount, numeric(12,2).
export const MAX_CLAIM_AMOUNT = 9_999_999_999.99;

// Postgres allows 65,535 parameters per query and a claim uses 5, so a batch can't be much bigger than this.
export const MAX_IMPORT_BATCH_SIZE = 10_000;

// A missing closing quote makes the rest of the file look like one huge row. Stop before it fills the memory.
export const MAX_CSV_ROW_BYTES = 1024 * 1024;

// How often the worker logs rows/sec and memory during an import.
export const IMPORT_LOG_EVERY_ROWS = 50_000;
