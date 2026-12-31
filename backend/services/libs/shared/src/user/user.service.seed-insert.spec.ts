import { UserService } from "./user.service";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";

// C1: the CSV seed path must never overwrite an existing user. It used to
// upsert (ON CONFLICT ... UPDATE password, role, ...), resetting the seeded
// password and role on every restart.
describe("UserService.createUserWithPassword (C1)", () => {
  it("inserts with ON CONFLICT DO NOTHING, never an update", async () => {
    const qb: any = {
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      orUpdate: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({}),
    };
    const companyService: any = {
      findGovByCountry: jest.fn().mockResolvedValue({
        companyId: 1,
        companyRole: CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
      }),
    };
    const service = new UserService(
      { createQueryBuilder: jest.fn().mockReturnValue(qb) } as any,
      {} as any,
      { get: jest.fn().mockReturnValue("NG") } as any,
      {} as any, {} as any, companyService, {} as any, {} as any, {} as any,
      {} as any, {} as any, {} as any,
      { getPasswordHash: (p: string) => `hashed:${p}` } as any, // passwordHashService
      {} as any, {} as any
    );

    await service.createUserWithPassword(
      "Test User",
      CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
      undefined,
      "123",
      "u@x.com",
      Role.Admin,
      "",
      undefined
    );

    expect(qb.orIgnore).toHaveBeenCalled();
    expect(qb.orUpdate).not.toHaveBeenCalled();
    // Stored through the hash service like every other password (H1).
    expect(qb.values).toHaveBeenCalledWith(expect.objectContaining({ password: "hashed:123" }));
    expect(qb.execute).toHaveBeenCalled();
  });
});
