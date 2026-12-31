import { HttpStatus } from "@nestjs/common";
import { ProgrammeService } from "./programme.service";
import { CaslAbilityFactory } from "../casl/casl-ability.factory";
import { Role } from "../casl/role.enum";
import { CompanyRole } from "../enum/company.role.enum";

// H2: authorise / issue / reject / config changes are DNA-only decisions,
// decided on the caller's role and the stored programme, never the request body.
describe("ProgrammeService decision roles", () => {
  let service: ProgrammeService;
  let getProgrammeById: jest.Mock;
  let findById: jest.Mock;

  beforeEach(() => {
    getProgrammeById = jest.fn().mockResolvedValue(undefined); // "not found" once past the gate
    findById = jest.fn().mockRejectedValue(new Error("reached lookup"));
    service = Object.create(ProgrammeService.prototype);
    Object.assign(service, {
      programmeLedger: { getProgrammeById },
      findById,
      helperService: { formatReqMessagesString: (k: string) => k },
      logger: { log: () => undefined },
      configService: { get: () => "CARBON_UNIFIED_SYSTEM" },
    });
  });

  const user = (companyRole: CompanyRole, role: Role, companyId = 5) =>
    ({ id: 1, companyId, companyRole, role, companyState: 1 } as any);
  const forbidden = { status: HttpStatus.FORBIDDEN };

  it.each([
    ["PD Admin", user(CompanyRole.PROJECT_DEVELOPER, Role.Admin)],
    ["PD Manager", user(CompanyRole.PROJECT_DEVELOPER, Role.Manager)],
    ["IC Admin", user(CompanyRole.INDEPENDENT_CERTIFIER, Role.Admin)],
    ["API Admin", user(CompanyRole.API, Role.Admin)],
    ["DNA ViewOnly", user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, Role.ViewOnly)],
    ["Ministry ViewOnly", user(CompanyRole.MINISTRY, Role.ViewOnly)],
    ["Ministry Admin", user(CompanyRole.MINISTRY, Role.Admin)],
    ["Ministry Manager", user(CompanyRole.MINISTRY, Role.Manager)],
  ])("refuses %s on all four actions before touching the programme", async (_n, u) => {
    const req: any = { programmeId: "P1", comment: "x", companyId: [u.companyId] };
    await expect(service.authorizeProgramme(req, u)).rejects.toMatchObject(forbidden);
    await expect(service.issueProgrammeCredit(req, u)).rejects.toMatchObject(forbidden);
    await expect(service.rejectProgramme(req, u)).rejects.toMatchObject(forbidden);
    await expect(service.updateCustomConstants(undefined, {} as any, u)).rejects.toMatchObject(forbidden);
    expect(getProgrammeById).not.toHaveBeenCalled();
    expect(findById).not.toHaveBeenCalled();
  });

  it.each([
    ["DNA Admin", user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, Role.Admin)],
    ["DNA Manager", user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, Role.Manager)],
    ["Root (ITMO importer)", user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, Role.Root)],
  ])("lets %s past the role gate", async (_n, u) => {
    const req: any = { programmeId: "P1", comment: "x" };
    // Past the gate the programme lookup runs; here it finds nothing.
    await expect(service.authorizeProgramme(req, u)).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
    await expect(service.issueProgrammeCredit(req, u)).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
    await expect(service.rejectProgramme(req, u)).rejects.toThrow("reached lookup");
  });

  it("checks CASL against the stored programme, not the body", () => {
    const pd = user(CompanyRole.PROJECT_DEVELOPER, Role.Admin, 5);
    const ability = new CaslAbilityFactory().createForUser(pd);
    const check = (programme: any) =>
      (service as any).assertCanUpdateStoredProgramme(programme, ability);
    expect(() => check({ programmeId: "P1", companyId: [5] })).not.toThrow();
    expect(() => check({ programmeId: "P2", companyId: [9] })).toThrow(
      expect.objectContaining(forbidden)
    );
  });
});
