import { Entity, Column, PrimaryGeneratedColumn, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { ProjectSectorEnum } from "../enum/project.sector.enum";

// One Risk Profile Template per project sector. The template itself holds no safeguards
// content - that lives on the versions (RiskProfileTemplateVersion) and the item tables
// keyed by versionId. This row is the stable handle plus two pieces of mutable state:
//
//  - activeVersionId / draftVersionId: denormalized pointers. They keep the template list
//    page to a single query and give the one-draft-at-a-time rule something to lock. A
//    SELECT ... FOR UPDATE on this row serializes draft creation and code generation.
//
//  - next*Seq: the per-template code high-water marks for all four item kinds (A1, R01,
//    M01, SES1). Codes are stable across versions and are never reused while anything
//    still holds them - an archived item still exists in its version and still owns its
//    code. They are NOT a one-way ratchet though: discarding a draft deletes its rows, and
//    the counters are recomputed from what survives, so the codes it burned come back.
//    CounterService is deliberately not used here: it is global (Agriculture would get R01
//    and Energy R02), it writes on its own connection so it is not enlisted in the caller's
//    transaction, and it cannot express a counter per template row.
@Entity()
@Unique("UQ_risk_profile_template_sector", ["sector"])
export class RiskProfileTemplate extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  templateId: string;

  @Column({ type: "enum", enum: ProjectSectorEnum, array: false })
  sector: ProjectSectorEnum;

  // The version projects load. Null only between template creation and the first publish.
  @Column({ type: "uuid", nullable: true })
  activeVersionId?: string;

  // The version the editor writes into. Null when there is no open draft.
  @Column({ type: "uuid", nullable: true })
  draftVersionId?: string;

  @Column({ type: "int", default: 0 })
  nextActivitySeq: number;

  @Column({ type: "int", default: 0 })
  nextRiskSeq: number;

  @Column({ type: "int", default: 0 })
  nextMeasureSeq: number;

  @Column({ type: "int", default: 0 })
  nextIndicatorSeq: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
