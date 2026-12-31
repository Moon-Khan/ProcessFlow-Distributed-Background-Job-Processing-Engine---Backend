// Columns an import file must have. Extra columns are allowed and ignored.
export const IMPORT_COLUMNS = ['user_id', 'amount', 'status', 'department', 'created_at'] as const;

// How often the worker logs rows/sec and memory during an import.
export const IMPORT_LOG_EVERY_ROWS = 10_000;
