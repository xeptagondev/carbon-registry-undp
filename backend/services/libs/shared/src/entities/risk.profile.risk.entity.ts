import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskProfileItemStatus } from "../enum/risk.profile.enum";
import { SesStandard } from "../enum/ses.standard.enum";

// A safeguards risk in one version of a template. Code form: R01, R02, ... (2-padded).
//
// Belongs to exactly one activity, referenced by code. Management measures and suggested
// indicators hang off the two link tables, also by code.
@Entity()
@Unique("UQ_risk_profile_risk_code", ["versionId", "code"])
@Index(["versionId", "status"])
@Index(["versionId", "activityCode"])
@Index(["templateId"])
export class RiskProfileRisk extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  templateId: string;

  @Column({ type: "uuid" })
  versionId: string;

  @Column({ type: "varchar" })
  code: string;

  @Column({ type: "int" })
  codeSeq: number;

  @Column({ type: "text" })
  description: string;

  // The owning activity's code within the same versionId. Exactly one, always set.
  @Column({ type: "varchar" })
  activityCode: string;

  // At least one, validated in the service.
  @Column({ type: "enum", enum: SesStandard, array: true })
  sesStandards: SesStandard[];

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
