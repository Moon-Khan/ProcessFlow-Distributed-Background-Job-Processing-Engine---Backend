import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReportJobId1797502912511 implements MigrationInterface {
  name = 'AddReportJobId1797502912511';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "reports" ADD COLUMN "job_id" character varying(36)');
    await queryRunner.query('CREATE UNIQUE INDEX "IDX_reports_job_id" ON "reports" ("job_id")');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_reports_job_id"');
    await queryRunner.query('ALTER TABLE "reports" DROP COLUMN "job_id"');
  }
}
