import { UserService } from "./user.service";
import { Role } from "../casl/role.enum";

// C5: values from the request must reach these queries as bound parameters,
// never inside the SQL text. Each test drives a method up to its query (the
// mock finds nothing, so the method then throws) and inspects .where().
describe("UserService bound queries (C5)", () => {
  const PAYLOAD = `1' OR '1'='1`;
  let service: UserService;
  let where: jest.Mock;

  beforeEach(() => {
    where = jest.fn().mockReturnThis();
    const qb: any = {
      where,
      addSelect: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
      getOne: jest.fn().mockResolvedValue(null),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const userRepo: any = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
    const helperService: any = {
      formatReqMessagesString: jest.fn().mockReturnValue("msg"),
      parseMongoQueryToSQL: jest.fn().mockReturnValue(`"companyId" = 5`),
    };
    service = new UserService(
      userRepo,
      { verbose: jest.fn(), error: jest.fn() } as any, // logger
      {} as any, helperService, {} as any, {} as any, {} as any, {} as any,
      {} as any, {} as any, {} as any, {} as any,
      { getPasswordHash: (p: string) => p, verify: async (p: string, s: string) => p === s } as any, // passwordHashService
      {} as any, {} as any
    );
  });

  const expectBound = (param: string, value: any) => {
    expect(where).toHaveBeenCalled();
    const [sql, params] = where.mock.calls[0];
    expect(sql).toContain(`:${param}`);
    expect(sql).not.toContain(String(value));
    expect(params).toEqual({ [param]: value });
    // the permission condition is still appended
    expect(sql).toContain(`"companyId" = 5`);
  };

  it("delete binds userId", async () => {
    await expect(
      service.delete(PAYLOAD as any, `{}`, { role: Role.Admin } as any)
    ).rejects.toBeDefined();
    expectBound("userId", PAYLOAD);
  });

  it("regenerateApiKey binds email", async () => {
    const email = `a@b.c' OR '1'='1`;
    await expect(service.regenerateApiKey(email, `{}`)).rejects.toBeDefined();
    expectBound("email", email.toLowerCase());
  });

  it("resetPassword binds the user id", async () => {
    await expect(
      service.resetPassword(PAYLOAD as any, { oldPassword: "x", newPassword: "y" } as any, `{}`)
    ).rejects.toBeDefined();
    expectBound("id", PAYLOAD);
  });
});
