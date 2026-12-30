import { HttpStatus } from "@nestjs/common";
import { DocumentManagementService } from "./document-management.service";
import { DocumentTypeEnum } from "../enum/document.type.enum";
import { CompanyRole } from "../enum/company.role.enum";

// H5: a document is only returned to callers who may see its project.
describe("DocumentManagementService.query project scope", () => {
  const doc = { refId: 11, programmeId: "P0001", documentType: DocumentTypeEnum.PROJECT_DESIGN_DOCUMENT };
  const project = { refId: "P0001", companyId: 5, independentCertifiers: [7] };
  let service: DocumentManagementService;
  let getProjectById: jest.Mock;

  beforeEach(() => {
    getProjectById = jest.fn(async (id: string) => (id === project.refId ? project : undefined));
    service = Object.create(DocumentManagementService.prototype);
    Object.assign(service, {
      documentsViewEntityRepository: {
        findOne: async ({ where }: any) => (where.refId === doc.refId ? doc : null),
      },
      programmeLedgerService: { getProjectById },
      helperService: { formatReqMessagesString: (k: string) => k },
    });
  });

  const q = (refId = doc.refId) => ({ refId, documentType: doc.documentType } as any);
  const user = (companyRole: CompanyRole, companyId: number) => ({ companyRole, companyId } as any);
  const refused = { status: HttpStatus.UNAUTHORIZED };

  it("returns the document to the owning PD", async () => {
    await expect(service.query(q(), user(CompanyRole.PROJECT_DEVELOPER, 5))).resolves.toEqual({ data: doc });
  });

  it("refuses a PD from another company", async () => {
    await expect(service.query(q(), user(CompanyRole.PROJECT_DEVELOPER, 9))).rejects.toMatchObject(refused);
  });

  it("returns it to the assigned IC and refuses any other IC", async () => {
    await expect(service.query(q(), user(CompanyRole.INDEPENDENT_CERTIFIER, 7))).resolves.toEqual({ data: doc });
    await expect(service.query(q(), user(CompanyRole.INDEPENDENT_CERTIFIER, 8))).rejects.toMatchObject(refused);
  });

  it.each([
    CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
    CompanyRole.MINISTRY,
    CompanyRole.EXECUTIVE_COMMITTEE,
    CompanyRole.CLIMATE_FUND,
  ])("returns it to %s without a project lookup", async (role) => {
    await expect(service.query(q(), user(role, 1))).resolves.toEqual({ data: doc });
    expect(getProjectById).not.toHaveBeenCalled();
  });

  it("still answers { data: null } for a missing document", async () => {
    await expect(service.query(q(999), user(CompanyRole.PROJECT_DEVELOPER, 5))).resolves.toEqual({ data: null });
  });
});
