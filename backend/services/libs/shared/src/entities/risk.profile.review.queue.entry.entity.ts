import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { ProjectSectorEnum } from "../enum/project.sector.enum";
import {
  RiskProfileItemType,
  RiskProfileReviewStatus,
  RiskProfileSourceReportType,
} from "../enum/risk.profile.enum";

// A free-text entry a project developer typed as "Other" in their project's risk register,
// queued for the registry to fold back into the sector template.
//
// The PRODUCER DOES NOT EXIST YET - the project-side risk register is step 2. It will call
// RiskProfileReviewQueueService.enqueue(dto, manager) from inside its own report-submit
// transaction. Until then this table stays empty and the Review Queue tab shows nothing.
//
// sourceKey is the producer's idempotency key (something stable per report field, e.g.
// `${reportId}:${linkedToCode}:${hashOfText}`). Without it every re-save of a PDD would
// duplicate the pending entries and the queue would be unusable within a week of step 2
// shipping. It is UNIQUE, and enqueue() must treat a conflict as success.
@Entity()
@Unique("UQ_risk_profile_review_entry_source", ["sourceKey"])
@Index(["templateId", "status"])
@Index(["projectRefId"])
export class RiskProfileReviewQueueEntry extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  entryId: string;

  @Column({ type: "enum", enum: ProjectSectorEnum, array: false })
  sector: ProjectSectorEnum;

  // Resolved at enqueue. Null if the sector had no template yet, so the entry is not lost.
  @Column({ type: "uuid", nullable: true })
  templateId?: string;

  @Column({ type: "enum", enum: RiskProfileItemType, array: false })
  itemType: RiskProfileItemType;

  // Exactly what the developer wrote. Never rewritten - the registry may edit the wording
  // for the library, but the developer's own report keeps what they typed.
  @Column({ type: "text" })
  submittedText: string;

  // Extra fields that only arrive when itemType is INDICATOR.
  @Column({ type: "text", nullable: true })
  submittedUnit?: string;

  @Column({ type: "text", nullable: true })
  submittedTarget?: string;

  @Column("varchar", { array: true, nullable: true })
  submittedMeansOfVerification?: string[];

  // Only arrives when itemType is RISK. A developer typing their own risk picks its SES
  // standards on the monitoring form - the one part of a custom risk that is already
  // structured - so it is carried here rather than re-chosen from scratch on review.
  @Column("varchar", { array: true, nullable: true })
  submittedSesStandards?: string[];

  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "text", nullable: true })
  projectName?: string;

  @Column({ type: "enum", enum: RiskProfileSourceReportType, array: false })
  reportType: RiskProfileSourceReportType;

  @Column({ type: "varchar", nullable: true })
  reportVersion?: string;

  // Deep-link target, so the reviewer can open the report the entry came from.
  @Column({ type: "varchar", nullable: true })
  reportId?: string;

  // The template version the report was pinned to when the entry was raised. Shown in the
  // review dialog as "Agriculture template V7 (active)".
  @Column({ type: "uuid", nullable: true })
  pinnedVersionId?: string;

  @Column({ type: "int", nullable: true })
  pinnedVersionNumber?: number;

  // What the developer attached their entry to: an activity (for a new risk) or a risk
  // (for a new measure or indicator).
  @Column({ type: "enum", enum: RiskProfileItemType, array: false, nullable: true })
  linkedToType?: RiskProfileItemType;

  @Column("varchar", { array: true, nullable: true })
  linkedToCodes?: string[];

  @Column({ type: "text" })
  submittedBy: string;

  @Column({ type: "bigint", nullable: true })
  submittedByCompanyId?: number;

  @Column({ type: "bigint" })
  submittedTime: number;

  @Column({
    type: "enum",
    enum: RiskProfileReviewStatus,
    array: false,
    default: RiskProfileReviewStatus.PENDING,
  })
  status: RiskProfileReviewStatus;

  // Set when the decision was ADD: the code of the item created in the draft.
  @Column({ type: "varchar", nullable: true })
  resultingItemCode?: string;

  @Column({ type: "uuid", nullable: true })
  resultingVersionId?: string;

  // Set when the decision was REJECT. Shared with the submitter.
  @Column({ type: "text", nullable: true })
  rejectReason?: string;

  @Column({ type: "text", nullable: true })
  reviewNote?: string;

  @Column({ type: "text", nullable: true })
  reviewedBy?: string;

  @Column({ type: "bigint", nullable: true })
  reviewedTime?: number;

  @Column({ type: "varchar", nullable: true })
  sourceKey?: string;
}
