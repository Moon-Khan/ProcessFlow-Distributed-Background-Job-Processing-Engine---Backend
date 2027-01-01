import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

// One row per finished batch, saved in the same transaction as the batch's claims.
// If the worker crashes, the next run continues after the highest last_row.
// The unique key stops two workers from saving the same part of a file twice.
@Entity({ name: 'import_batches' })
@Unique('UQ_import_batches_job_id_first_row', ['jobId', 'firstRow'])
export class ImportBatch {
  @PrimaryGeneratedColumn({ type: 'int' })
  id!: number;

  @Column({ name: 'job_id', type: 'varchar', length: 36 })
  jobId!: string;

  @Column({ name: 'first_row', type: 'int' })
  firstRow!: number;

  @Column({ name: 'last_row', type: 'int' })
  lastRow!: number;

  @Column({ name: 'rows_saved', type: 'int' })
  rowsSaved!: number;

  @Column({ name: 'rows_failed', type: 'int' })
  rowsFailed!: number;

  // Size of the error file after this batch. Anything beyond it was written by a batch that never committed.
  @Column({ name: 'error_file_bytes', type: 'int' })
  errorFileBytes!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
