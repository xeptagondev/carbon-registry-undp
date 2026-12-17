import { Entity, Column, PrimaryGeneratedColumn, Index } from "typeorm";
import { EntitySubject } from "./entity.subject";
import {
  EvidenceDocType,
  EvidenceOwnerScope,
  EvidenceProducer,
  EvidenceVisibility,
} from "../enum/project.ses.enum";

// A document or link substantiating something in the register: the screening document on the
// record, supporting material on a risk or measure, or the means-of-verification file behind an
// indicator's reported value.
//
// STORES A BARE STORAGE KEY, NEVER A URL. storageKey holds what the file handler returned -
// "documents/foo.pdf" - and the global file-url interceptor resolves keys to URLs on outbound
// HTTP responses using whichever backend is active. Writing a URL here would pin the row to one
// storage backend and to one signing lifetime, and would break the moment FILE_SERVICE changes.
// Server-side consumers that bypass the interceptor - email attachments, PDF generation,
// exports - must call resolveStoredFile(); anything taking a reference back from a client must
// call toStorageKey(). externalUrl is the separate case of a developer citing a published page
// rather than uploading anything.
//
// OWNER IS POLYMORPHIC (ownerScope + ownerId) rather than four nullable columns. Evidence is
// read "everything attached to this record" or "everything attached to this indicator", never
// "every indicator-scoped row in the system joined to its indicator", so the join a real
// foreign key would buy is one this table never performs.
@Entity()
@Index(["ownerScope", "ownerId"])
@Index(["recordId"])
@Index(["projectRefId", "visibility"])
export class ProjectSesEvidence extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  evidenceId: string;

  @Column({ type: "uuid" })
  recordId: string;

  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "enum", enum: EvidenceOwnerScope, array: false })
  ownerScope: EvidenceOwnerScope;

  // The recordId, riskId, measureId or indicatorId this hangs off, per ownerScope.
  @Column({ type: "uuid" })
  ownerId: string;

  @Column({ type: "enum", enum: EvidenceDocType, array: false, nullable: true })
  docType?: EvidenceDocType;

  @Column({ type: "text", nullable: true })
  title?: string;

  // A bare storage key. Mutually exclusive with externalUrl in practice, though neither is
  // required: an indicator can cite a means of verification without attaching anything.
  @Column({ type: "text", nullable: true })
  storageKey?: string;

  // A developer citing a page that already exists publicly. Left exactly as given; it matches
  // no storage prefix, so the interceptor leaves it alone.
  @Column({ type: "text", nullable: true })
  externalUrl?: string;

  // Recorded where available so a later reader can tell whether the file behind a key is still
  // the file the certifier reviewed.
  @Column({ type: "varchar", nullable: true })
  fileHash?: string;

  @Column({ type: "bigint", nullable: true })
  evidenceDate?: number;

  @Column({ type: "enum", enum: EvidenceProducer, array: false, nullable: true })
  producedBy?: EvidenceProducer;

  // "Who Can See It" on the form. Restricted covers documents naming individuals - grievance
  // records and FPIC minutes routinely do - which is why this is per document rather than a
  // project-wide setting.
  @Column({
    type: "enum",
    enum: EvidenceVisibility,
    array: false,
    default: EvidenceVisibility.AUTHORIZED,
  })
  visibility: EvidenceVisibility;

  @Column({ type: "bigint", nullable: true })
  disclosedTime?: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
