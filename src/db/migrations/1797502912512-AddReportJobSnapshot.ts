import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReportJobSnapshot1797502912512 implements MigrationInterface {
  name = 'AddReportJobSnapshot1797502912512';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "reports" ADD COLUMN "job_snapshot" jsonb');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "reports" DROP COLUMN "job_snapshot"');
  }
}
