import { HttpStatus } from "@nestjs/common";
import { CreditTransactionsManagementService } from "./credit-transactions-management.service";
import { HelperService } from "../util/helpers.service";
import { CompanyRole } from "../enum/company.role.enum";

// H9: a PD's own-transfers rule must not be widened by the client's filterOr.
describe("CreditTransactionsManagementService.queryTransfers ownership", () => {
  const col = (name: string, type: any = "varchar") => ({
    propertyName: name,
    databaseName: name,
    type,
    isSelect: true,
  });
  const metadata = { columns: [col("senderId", "int"), col("recieverId", "int"), col("status")] };

  let calls: { method: string; sql: string; params?: any }[];
  let service: CreditTransactionsManagementService;

  beforeEach(() => {
    calls = [];
    const qb: any = {
      where: (sql: string, params?: any) => (calls.push({ method: "where", sql, params }), qb),
      andWhere: (sql: string, params?: any) => (calls.push({ method: "andWhere", sql, params }), qb),
      orderBy: () => qb,
      skip: () => qb,
      take: () => qb,
      getManyAndCount: async () => [[], 0],
    };
    service = Object.create(CreditTransactionsManagementService.prototype);
    Object.assign(service, {
      creditBlockTransfersViewEntityRepository: { metadata, createQueryBuilder: () => qb },
      helperService: new HelperService({} as any, { t: (k: string) => k } as any),
    });
  });

  const pd = { companyRole: CompanyRole.PROJECT_DEVELOPER, companyId: 7 } as any;
  const bypass = () => ({
    page: 1,
    size: 10,
    filterOr: [{ key: "senderId", operation: "!=", value: -1 }],
  });

  it("ANDs the PD rule as its own group, outside the client's OR", async () => {
    await service.queryTransfers(bypass() as any, undefined, pd);

    const where = calls.find((c) => c.method === "where");
    const own = calls.find((c) => c.method === "andWhere");
    // The client's OR stays in its own parenthesised clause...
    expect(where.sql).toBe('("senderId" != :flt_0)');
    expect(where.sql).not.toMatch(/recieverId/);
    // ...and the ownership rule is a separate, bound AND condition.
    expect(own.sql).toBe(
      '("creditTx"."senderId" = :ownCompanyId OR "creditTx"."recieverId" = :ownCompanyId)'
    );
    expect(own.params).toEqual({ ownCompanyId: 7 });
  });

  it("still applies the PD rule when the client sends no filter", async () => {
    await service.queryTransfers({ page: 1, size: 10 } as any, undefined, pd);
    expect(calls.map((c) => c.method)).toEqual(["andWhere"]);
  });

  it("adds no ownership rule for DNA", async () => {
    const dna = { companyRole: CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, companyId: 1 } as any;
    await service.queryTransfers(bypass() as any, undefined, dna);
    expect(calls.some((c) => c.method === "andWhere")).toBe(false);
  });

  it("still refuses IC", async () => {
    const ic = { companyRole: CompanyRole.INDEPENDENT_CERTIFIER, companyId: 3 } as any;
    await expect(service.queryTransfers(bypass() as any, undefined, ic)).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
    });
  });
});
