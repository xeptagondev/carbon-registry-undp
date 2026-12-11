import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";

// Links a risk to a suggested indicator within one template version, carrying the order
// the registry admin dragged the tags into - that is the order developers see.
//
// There is deliberately NO unique constraint on (versionId, riskCode, sortOrder):
// reordering through one would need a deferrable constraint or a two-phase shuffle.
// The order is instead always rewritten as a whole list in one transaction, by
// RiskProfileItemService.setIndicatorOrder.
//
// As with the measure link, archiving an indicator leaves its links in place.
@Entity()
@Unique("UQ_risk_profile_risk_indicator_link", ["versionId", "riskCode", "indicatorCode"])
@Index(["versionId", "indicatorCode"])
@Index(["templateId"])
export class RiskProfileRiskIndicatorLink extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid" })
  templateId: string;

  @Column({ type: "uuid" })
  versionId: string;

  @Column({ type: "varchar" })
  riskCode: string;

  @Column({ type: "varchar" })
  indicatorCode: string;

  @Column({ type: "int", default: 0 })
  sortOrder: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;
}
