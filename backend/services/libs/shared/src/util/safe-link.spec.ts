import { HttpStatus } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { isHttpUrl, isScriptUrl } from "./safe-link";
import { DocumentManagementService } from "../document-management/document-management.service";
import { ProjectSafeguardsValidator } from "../project-safeguards/project-safeguards.validator";
import { OrganisationUpdateDto } from "../dto/organisation.update.dto";

// F3: stored values that are rendered as links must not carry a script scheme.
describe("F3 link scheme checks", () => {
  describe("safe-link helpers", () => {
    it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", " java\tscript:alert(1)", "data:text/html,x", "vbscript:x"])(
      "treats %j as a script URL",
      (v) => {
        expect(isScriptUrl(v)).toBe(true);
        expect(isHttpUrl(v)).toBe(false);
      }
    );

    it.each(["https://example.org/a.pdf", "http://x", "documents/a.pdf", "link", "Note: see report"])(
      "does not treat %j as a script URL",
      (v) => expect(isScriptUrl(v)).toBe(false)
    );
  });

  describe("DocumentManagementService.uploadDocument (echoed-back value)", () => {
    let service: DocumentManagementService;

    beforeEach(() => {
      service = Object.create(DocumentManagementService.prototype);
      Object.assign(service, {
        helperService: { isValidDataUri: () => false, formatReqMessagesString: (k: string) => k },
        fileHandler: { uploadFile: jest.fn() },
      });
      // getUrlFileExtension and fileExtensionMap are instance fields, so copy them from a real instance.
      const real = new (DocumentManagementService as any)();
      Object.assign(service, { getUrlFileExtension: real.getUrlFileExtension, fileExtensionMap: real.fileExtensionMap });
    });

    it("refuses a javascript: value that ends in a file extension", async () => {
      await expect(service.uploadDocument(0 as any, "P1", "javascript:alert(1)//x.pdf")).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
      });
    });

    it("keeps a storage key, and recovers the key from one of our URLs", async () => {
      await expect(service.uploadDocument(0 as any, "P1", "documents/a.pdf")).resolves.toBe("documents/a.pdf");
      await expect(service.uploadDocument(0 as any, "P1", "http://localhost:3000/local/documents/a.pdf")).resolves.toBe(
        "documents/a.pdf"
      );
    });

    it("keeps a legacy absolute http(s) URL", async () => {
      await expect(service.uploadDocument(0 as any, "P1", "https://bucket.example.com/old/a.pdf")).resolves.toBe(
        "https://bucket.example.com/old/a.pdf"
      );
    });
  });

  describe("ProjectSafeguardsValidator evidence links", () => {
    const register = (evidence: any) => ({ risks: [{ text: "r", evidence: [evidence] }] } as any);

    it("refuses a javascript: external link", () => {
      expect(() => ProjectSafeguardsValidator.validateRegister(register({ externalUrl: "javascript:alert(1)" }))).toThrow(
        /link must be a web address/
      );
    });

    it("allows a web address and free text", () => {
      expect(() => ProjectSafeguardsValidator.validateRegister(register({ externalUrl: "https://example.org" }))).not.toThrow();
      expect(() => ProjectSafeguardsValidator.validateRegister(register({ externalUrl: "link" }))).not.toThrow();
    });
  });

  describe("organisation website", () => {
    const errorsFor = async (website: string) =>
      (await validate(plainToInstance(OrganisationUpdateDto, { website }))).filter((e) => e.property === "website");

    it.each(["javascript:alert(1)", "ok.com", "ftp://ok.com"])("rejects %j", async (w) => {
      expect(await errorsFor(w)).toHaveLength(1);
    });

    it("accepts an https URL", async () => {
      expect(await errorsFor("https://ok.com")).toHaveLength(0);
    });
  });
});
