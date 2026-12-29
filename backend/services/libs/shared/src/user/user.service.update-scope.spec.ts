import { HttpStatus } from "@nestjs/common";
import { UserService } from "./user.service";
import { Role } from "../casl/role.enum";

// An update that changes nothing must still respect the caller's permission
// scope: findById is unscoped, so returning its record unchecked let an
// admin read any user (code review finding on the C7 change).
describe("UserService.update no-op path", () => {
  const target = { id: 42, name: "Other", phoneNo: "", role: Role.Admin, email: "o@x.com" };
  let where: jest.Mock;
  let getCount: jest.Mock;
  let service: UserService;

  beforeEach(() => {
    where = jest.fn().mockReturnThis();
    getCount = jest.fn();
    const userRepo: any = {
      findOneBy: jest.fn().mockResolvedValue(target),
      createQueryBuilder: jest.fn().mockReturnValue({ where, getCount }),
    };
    service = new UserService(
      userRepo,
      { verbose: jest.fn(), error: jest.fn() } as any,
      {} as any,
      {
        formatReqMessagesString: jest.fn().mockReturnValue("msg"),
        parseMongoQueryToSQL: jest.fn().mockReturnValue(`"companyId" = 5`),
      } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      {} as any, {} as any, {} as any, {} as any, {} as any
    );
  });

  const caller: any = { id: 1, role: Role.Admin };

  it("refuses with 403 and returns no record when the user is outside the caller's scope", async () => {
    getCount.mockResolvedValue(0);
    await expect(
      service.update({ id: 42 } as any, `{}`, caller, undefined)
    ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    const [sql, params] = where.mock.calls[0];
    expect(sql).toContain(`id = :id`);
    expect(sql).toContain(`"companyId" = 5`); // the permission condition
    expect(params).toEqual({ id: 42 });
  });

  it("returns the record when the caller may update that user", async () => {
    getCount.mockResolvedValue(1);
    const res: any = await service.update({ id: 42 } as any, `{}`, caller, undefined);
    expect(res.statusCode).toBe(HttpStatus.OK);
    expect(res.data).toBe(target);
  });
});
