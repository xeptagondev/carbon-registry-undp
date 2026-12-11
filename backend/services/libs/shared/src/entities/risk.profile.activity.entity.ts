import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskProfileItemStatus } from "../enum/risk.profile.enum";

// A project activity in one version of a template. Code form: A1, A2, ... (unpadded).
//
// Risks point at an activity by CODE, not by this row's id - that is what makes cloning a
// version a plain field swap instead of an id-remapping exercise across four tables.
@Entity()
@Unique("UQ_risk_profile_activity_code", ["versionId", "code"])
@Index(["versionId", "status"])
@Index(["templateId"])
export class RiskProfileActivity extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  templateId: string;

  @Column({ type: "uuid" })
  versionId: string;

  @Column({ type: "varchar" })
  code: string;

  // The numeric part of the code, kept so ordering by code does not sort A10 before A2.
  @Column({ type: "int" })
  codeSeq: number;

  // A short label for lists and pickers; description carries the detail. Activity is the
  // only item kind with one - the other three are named by their description alone.
  @Column({ type: "text" })
  name: string;

  @Column({ type: "text" })
  description: string;

  @Column({ type: "int", default: 0 })
  sortOrder: number;

  @Column({
    type: "enum",
    enum: RiskProfileItemStatus,
    array: false,
    default: RiskProfileItemStatus.ACTIVE,
  })
  status: RiskProfileItemStatus;

  @Column({ type: "text", nullable: true })
  archiveReason?: string;

  @Column({ type: "text", nullable: true })
  archivedBy?: string;

  @Column({ type: "bigint", nullable: true })
  archivedTime?: number;

  // versionNumber in which this item's content last changed. Lets the publish diff tell
  // "edited" from "unchanged" without comparing every field of every row.
  @Column({ type: "int", nullable: true })
  revisedInVersion?: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
