import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";

// Links a risk to a management measure, many-to-many, within one template version.
//
// Both ends are referenced by CODE and the row carries its own versionId, so a link is
// intra-version by construction and cloning a version needs no id remapping.
//
// Note: archiving a measure does NOT delete its links. The risk keeps showing the measure
// as an archived chip, un-archiving restores it cleanly, and the project-facing reads
// filter archived targets out instead.
@Entity()
@Unique("UQ_risk_profile_risk_measure_link", ["versionId", "riskCode", "measureCode"])
@Index(["versionId", "measureCode"])
@Index(["templateId"])
export class RiskProfileRiskMeasureLink extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  templateId: string;

  @Column({ type: "uuid" })
  versionId: string;

  @Column({ type: "varchar" })
  riskCode: string;

  @Column({ type: "varchar" })
  measureCode: string;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;
}
