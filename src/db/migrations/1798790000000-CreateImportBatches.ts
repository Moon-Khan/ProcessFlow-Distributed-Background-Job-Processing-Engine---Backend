import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateImportBatches1798790000000 implements MigrationInterface {
  name = 'CreateImportBatches1798790000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "import_batches" (
        "id" SERIAL NOT NULL,
        "job_id" character varying(36) NOT NULL,
        "first_row" integer NOT NULL,
        "last_row" integer NOT NULL,
        "rows_saved" integer NOT NULL,
        "rows_failed" integer NOT NULL,
        "error_file_bytes" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_import_batches_job_id_first_row" UNIQUE ("job_id", "first_row"),
        CONSTRAINT "PK_import_batches" PRIMARY KEY ("id")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "import_batches"');
  }
}
