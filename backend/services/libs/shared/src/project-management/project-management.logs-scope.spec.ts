import { HttpStatus } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { ProjectManagementService } from "./project-management.service";
import { CompanyRole } from "../enum/company.role.enum";
import { ProjectManagementController } from "../../../../src/national-api/project-management.controller";

// H4: project audit logs must need a login and respect project visibility.
describe("ProjectManagementService.getLogs visibility", () => {
  const project = { refId: "P-1", company: { companyId: 10 }, certifierId: ["20"] };
  let service: ProjectManagementService;
  let getLogs: jest.Mock;

  beforeEach(() => {
    getLogs = jest.fn().mockResolvedValue([{ id: 1 }]);
    service = Object.create(ProjectManagementService.prototype);
    Object.assign(service, {
      projectDetailsViewRepo: {
        createQueryBuilder: () => ({
          where: (_sql: string, p: { refId: string }) => ({
            getOne: async () => (p.refId === project.refId ? project : undefined),
          }),
        }),
      },
      auditLogService: { getLogs },
      helperService: { formatReqMessagesString: (k: string) => k },
    });
  });

  const user = (companyRole: CompanyRole, companyId: number) =>
    ({ companyRole, companyId } as any);

  it("returns logs to the owning PD", async () => {
    await expect(
      service.getLogs("P-1", user(CompanyRole.PROJECT_DEVELOPER, 10))
    ).resolves.toEqual([{ id: 1 }]);
  });

  it("refuses another company's PD without reading the logs", async () => {
    await expect(
      service.getLogs("P-1", user(CompanyRole.PROJECT_DEVELOPER, 99))
    ).rejects.toMatchObject({ status: HttpStatus.UNAUTHORIZED });
    expect(getLogs).not.toHaveBeenCalled();
  });

  it("allows the assigned IC and refuses any other IC", async () => {
    await expect(
      service.getLogs("P-1", user(CompanyRole.INDEPENDENT_CERTIFIER, 20))
    ).resolves.toBeDefined();
    await expect(
      service.getLogs("P-1", user(CompanyRole.INDEPENDENT_CERTIFIER, 21))
    ).rejects.toMatchObject({ status: HttpStatus.UNAUTHORIZED });
  });

  it("allows DNA", async () => {
    await expect(
      service.getLogs("P-1", user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, 1))
    ).resolves.toBeDefined();
  });

  it("404s an unknown project and 400s a missing refId", async () => {
    await expect(
      service.getLogs("P-404", user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, 1))
    ).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
    await expect(
      service.getLogs(undefined, user(CompanyRole.DESIGNATED_NATIONAL_AUTHORITY, 1))
    ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
  });

  it("guards the logs route with JWT auth and the policy guard", () => {
    const guards =
      Reflect.getMetadata(GUARDS_METADATA, ProjectManagementController.prototype.getLogs) ?? [];
    const names = guards.map((g: any) => g.name);
    expect(names).toEqual(expect.arrayContaining(["JwtAuthGuard", "PoliciesGuard"]));
  });
});
