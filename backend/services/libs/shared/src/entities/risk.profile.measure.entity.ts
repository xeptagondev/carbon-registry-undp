import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskProfileItemStatus } from "../enum/risk.profile.enum";

// A management measure in one version of a template. Code form: M01, M02, ... (2-padded).
//
// One measure can serve several risks; the relationship lives entirely in
// RiskProfileRiskMeasureLink, so a measure carries no risk reference of its own.
@Entity()
@Unique("UQ_risk_profile_measure_code", ["versionId", "code"])
@Index(["versionId", "status"])
@Index(["templateId"])
export class RiskProfileMeasure extends EntitySubject {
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
