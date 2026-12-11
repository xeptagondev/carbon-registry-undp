import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskProfileItemStatus } from "../enum/risk.profile.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";

// A monitoring indicator in one version of a template. Code form: SES1, SES2, ...
//
// Linked to risks as "suggested indicators" via RiskProfileRiskIndicatorLink, which also
// carries the order the registry dragged them into.
@Entity()
@Unique("UQ_risk_profile_indicator_code", ["versionId", "code"])
@Index(["versionId", "status"])
@Index(["templateId"])
export class RiskProfileIndicator extends EntitySubject {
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

  @Column({ type: "enum", enum: RiskIndicatorUnit, array: false })
  unit: RiskIndicatorUnit;

  // Free text rather than a number: real targets read "100%", "All affected groups",
  // "Set by project".
  @Column({ type: "text", nullable: true })
  target?: string;

  // Ordered - array position IS the order shown to developers, and the first entry is the
  // one pre-selected for them. Small, always read and written whole, never joined, so an
  // array beats a child table here.
  @Column("varchar", { array: true, nullable: true })
  meansOfVerification?: string[];

  // Scoring shape. pass_fail indicators only ever need the fail/pass bands of criteria;
  // progressive indicators also require needsWork. Enforced in the write DTO, not here.
  @Column({ type: "enum", enum: RiskIndicatorType, array: false })
  type: RiskIndicatorType;

  @Column({ type: "jsonb" })
  criteria: { fail: string; needsWork?: string; pass: string };

  @Column({ type: "boolean", default: false })
  sexDisaggregated: boolean;

  // Free prose on where the number comes from - distinct from meansOfVerification, which
  // is a list of evidence TYPES a developer can pick from, not a description of a source.
  @Column({ type: "text", nullable: true })
  dataSourceHint?: string;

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
