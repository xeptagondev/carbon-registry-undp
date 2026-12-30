import { ForbiddenException } from "@nestjs/common";
import { PoliciesGuardEx } from "./policy.guard";
import { CaslAbilityFactory } from "./casl-ability.factory";
import { Action } from "./action.enum";
import { Role } from "./role.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { CreditAuditLog } from "../entities/credit.audit.log.entity";
import { ProgrammeTransfer } from "../entities/programme.transfer";

// H3: a role CASL grants no access must be refused, not handed an empty filter.
describe("PoliciesGuardEx fails closed", () => {
  const helper: any = { formatReqMessagesString: (k: string) => k };
  const reflector: any = { get: () => undefined };

  const run = async (GuardClass: any, user: any) => {
    const req: any = { user, body: {} };
    const ctx: any = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => undefined,
    };
    const guard = new GuardClass(reflector, new CaslAbilityFactory(), helper);
    const result = await guard.canActivate(ctx);
    return { result, req };
  };

  const user = (companyRole: CompanyRole, role: Role, companyId = 5) => ({
    id: 1,
    companyId,
    companyRole,
    role,
    companyState: 1,
  });

  const AuditLogRead = PoliciesGuardEx(true, Action.Read, CreditAuditLog, true);
  const TransferRead = PoliciesGuardEx(true, Action.Read, ProgrammeTransfer, true);

  it("refuses a role with no read rule (PD on national accounting)", async () => {
    await expect(
      run(AuditLogRead, user(CompanyRole.PROJECT_DEVELOPER, Role.Admin))
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("lets an unconditionally allowed role through with no filter (DNA Admin)", async () => {
    const { result, req } = await run(
      AuditLogRead,
      user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, Role.Admin)
    );
    expect(result).toBe(true);
    expect(req.abilityCondition).toBeUndefined();
  });

  it("still injects the condition for a conditionally allowed role (PD on transfers)", async () => {
    const { result, req } = await run(
      TransferRead,
      user(CompanyRole.PROJECT_DEVELOPER, Role.Admin, 5)
    );
    expect(result).toBe(true);
    expect(JSON.stringify(req.abilityCondition)).toContain("5");
  });

  it("refuses a role with no transfer rule (API role on the legacy transfer query)", async () => {
    await expect(
      run(TransferRead, user(CompanyRole.API, Role.Admin))
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
