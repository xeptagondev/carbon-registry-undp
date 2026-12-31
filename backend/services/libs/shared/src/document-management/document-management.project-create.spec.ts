import { DocumentManagementService } from "./document-management.service";
import { DocumentTypeEnum } from "../enum/document.type.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";
import { ProjectProposalStage } from "../enum/projectProposalStage.enum";

// H8: a new project's ledger record takes only its form fields from the
// request; credit totals and other system fields can't be set by the caller.
describe("DocumentManagementService INF project creation", () => {
  let createProject: jest.Mock;
  let service: DocumentManagementService;

  beforeEach(() => {
    createProject = jest.fn(async (p) => ({ ...p }));
    service = Object.create(DocumentManagementService.prototype);
    Object.assign(service, {
      configService: { get: () => true },
      counterService: { incrementCount: async () => "P0001" },
      getLastDocumentVersion: async () => 0,
      companyService: {
        findByCompanyId: async (id: number) =>
          id === 5
            ? { companyId: 5, name: "Dev Co", companyRole: CompanyRole.PROJECT_DEVELOPER }
            : { companyId: id, companyRole: CompanyRole.INDEPENDENT_CERTIFIER },
      },
      documentRepository: { save: async (d: any) => ({ ...d, id: 9 }) },
      programmeLedgerService: { createProject },
      emailHelperService: {
        sendEmailToDNAAdmins: async () => undefined,
        sendEmailToICAdmins: async () => undefined,
      },
      logProjectStage: async () => undefined,
      cadTrustSyncEnqueue: { enqueueProjectCreate: async () => undefined },
      helperService: { formatReqMessagesString: (k: string) => k },
      logger: { log: () => undefined, error: () => undefined },
    });
  });

  it("ignores credit totals and system fields sent in the form", async () => {
    const pdAdmin: any = {
      id: 1,
      companyId: 5,
      companyRole: CompanyRole.PROJECT_DEVELOPER,
      role: Role.Admin,
    };
    await service.addDocument(
      {
        documentType: DocumentTypeEnum.INITIAL_NOTIFICATION_FORM,
        data: {
          title: "Solar farm",
          independentCertifiers: [7],
          sector: "ENERGY",
          sectoralScope: "ENERGY_INDUSTRIES",
          // forged ledger / system fields
          creditBalance: 1000000,
          creditIssued: 1000000,
          creditRetired: 5,
          creditTransferred: 5,
          creditEst: 999,
          companyId: 99,
          refId: "HACK",
          projectProposalStage: "AUTHORISED",
          cooperativeApproachId: "CA-1",
        },
      } as any,
      pdAdmin
    );

    const project = createProject.mock.calls[0][0];
    expect(project.title).toBe("Solar farm");
    expect(project.independentCertifiers).toEqual([7]);
    expect(project.sector).toBe("ENERGY");
    expect(project.sectoralScope).toBe("ENERGY_INDUSTRIES");
    expect(project.refId).toBe("P0001");
    expect(project.companyId).toBe(5);
    expect(project.projectProposalStage).toBe(ProjectProposalStage.PENDING);
    for (const forged of [
      "creditBalance",
      "creditIssued",
      "creditRetired",
      "creditTransferred",
      "creditEst",
      "cooperativeApproachId",
    ]) {
      expect(project[forged]).toBeUndefined();
    }
  });
});
