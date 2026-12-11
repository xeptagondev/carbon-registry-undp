import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskProfileVersionStatus } from "../enum/risk.profile.enum";

// One version of a sector's Risk Profile Template.
//
// Versioning is copy-on-draft-create: opening a draft deep-copies every item and link row
// from the active version under a new versionId, so reading any version - including one a
// project report pinned years ago - is a flat `WHERE versionId = :v`. Publishing only
// flips statuses; it never rewrites rows that an older published version still reads, so
// a published version is immutable in practice as well as by rule.
//
// Exactly one DRAFT and one ACTIVE per template, enforced by two partial unique indexes
// created in the migration (TypeORM decorators cannot express a WHERE clause, and
// synchronize will not create them - see 1788100000000-RiskProfileTemplates.ts).
@Entity()
@Unique("UQ_risk_profile_template_version_number", ["templateId", "versionNumber"])
@Index(["templateId", "status"])
export class RiskProfileTemplateVersion extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  versionId: string;

  @Column({ type: "uuid" })
  templateId: string;

  // Sequential from 1. Shown in the UI as "V7".
  @Column({ type: "int" })
  versionNumber: number;

  @Column({
    type: "enum",
    enum: RiskProfileVersionStatus,
    array: false,
    default: RiskProfileVersionStatus.DRAFT,
  })
  status: RiskProfileVersionStatus;

  @Column({ type: "text", nullable: true })
  releaseNote?: string;

  // The version this draft was copied from. Null on V1, which starts empty.
  @Column({ type: "uuid", nullable: true })
  clonedFromVersionId?: string;

  // Bumped by every item mutation, so the list page can show "last saved" without
  // scanning the item tables.
  @Column({ type: "bigint", nullable: true })
  lastSavedTime?: number;

  @Column({ type: "text", nullable: true })
  lastSavedBy?: string;

  @Column({ type: "bigint", nullable: true })
  publishedTime?: number;

  @Column({ type: "text", nullable: true })
  publishedBy?: string;

  // Reference to the append-only ledger record written at publish. Carries the versionId
  // as its txId - see RiskProfileTemplateService.publish.
  @Column({ type: "text", nullable: true })
  ledgerTxId?: string;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;
}
