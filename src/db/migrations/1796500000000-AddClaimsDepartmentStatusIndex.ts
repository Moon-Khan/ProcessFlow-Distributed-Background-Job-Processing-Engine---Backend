import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddClaimsDepartmentStatusIndex1796500000000 implements MigrationInterface {
  name = 'AddClaimsDepartmentStatusIndex1796500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX "IDX_claims_department_status" ON "claims" ("department", "status")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_claims_department_status"');
  }
}
