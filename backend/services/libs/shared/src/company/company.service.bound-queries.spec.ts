import { CompanyService } from "./company.service";
import { CompanyRole } from "../enum/company.role.enum";

// C5: companyId / taxId must reach these queries as bound parameters, never
// inside the SQL text. The mock finds no company, so each method throws right
// after its query; the test then inspects what .where() received.
describe("CompanyService bound queries (C5)", () => {
  const PAYLOAD = `1' OR '1'='1`;
  let service: CompanyService;
  let where: jest.Mock;

  beforeEach(() => {
    where = jest.fn().mockReturnThis();
    const companyRepo: any = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where,
        getOne: jest.fn().mockResolvedValue(null),
      }),
    };
    const helperService: any = {
      formatReqMessagesString: jest.fn().mockReturnValue("msg"),
      parseMongoQueryToSQL: jest.fn().mockReturnValue(`"companyId" = 5`),
    };
    service = new CompanyService(
      companyRepo,
      {} as any, {} as any,
      { verbose: jest.fn(), error: jest.fn() } as any, // logger
      {} as any, helperService,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
  });

  const expectBound = (param: string, value: any) => {
    expect(where).toHaveBeenCalled();
    const [sql, params] = where.mock.calls[0];
    expect(sql).toContain(`:${param}`);
    expect(sql).not.toContain(String(value));
    expect(params).toEqual({ [param]: value });
    expect(sql).toContain(`"companyId" = 5`); // permission condition kept
  };

  it.each([
    ["suspend", (s: CompanyService) => s.suspend(PAYLOAD as any, {} as any, "r", `{}`)],
    ["activate", (s: CompanyService) => s.activate(PAYLOAD as any, {} as any, "r", `{}`)],
    ["approve", (s: CompanyService) => s.approve(PAYLOAD as any, `{}`)],
    ["reject", (s: CompanyService) => s.reject(PAYLOAD as any, {} as any, "r", `{}`)],
  ])("%s binds companyId", async (_name, run) => {
    await expect(run(service)).rejects.toBeDefined();
    expectBound("companyId", PAYLOAD);
  });

  it("update binds companyId from the body", async () => {
    await expect(
      service.update(
        { companyId: PAYLOAD, companyRole: CompanyRole.PROJECT_DEVELOPER } as any,
        `{}`
      )
    ).rejects.toBeDefined();
    expectBound("companyId", PAYLOAD);
  });

  it("sync binds taxId", async () => {
    await expect(
      service.sync(
        { organizationIdentifierId: PAYLOAD, organisationUpdateDto: {} } as any,
        `{}`
      )
    ).rejects.toBeDefined();
    expectBound("taxId", PAYLOAD);
  });
});
