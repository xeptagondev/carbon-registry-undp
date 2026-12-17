import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskSignificance } from "../enum/risk.significance.enum";
import {
  AssessmentRating,
  AssessmentScope,
  SesSourceReportType,
} from "../enum/project.ses.enum";

// One reviewer verdict on a submitted register: what the independent certifier recorded on the
// Verification Report's safeguards step.
//
// A SEPARATE TABLE, NOT A COLUMN ON THE ROW REVIEWED. The client's ER puts the certifier's
// rating on the monitoring entry itself, which cannot survive two facts about this workflow:
// the certifier writes AFTER the developer's record is submitted and must not mutate it, and a
// verification report can be re-submitted as a later version. A column would be silently
// overwritten by the re-submission and the first verdict would be gone - exactly the history an
// auditor asks for. Keyed by (scope, targetId, source document, source document version), both
// verdicts are kept and the monitoring record stays immutable.
//
// ONE TABLE FOR EVERY VERDICT. Record scope carries the overall Remarks note and no rating;
// Indicator scope carries the per-indicator rating against the profile's criteria bands. Risk
// scope - the client's ProjectRisk.validatorReview - is unwritten by any UI today and needs a
// row type rather than a migration whenever it is wanted.
//
// NO VERSION OF ITS OWN. A verification report's safeguards step is not separately versioned:
// its verdicts attach to the monitoring record they reviewed ("rated against V1.2") through
// recordId, so there is one version ladder per monitoring cycle rather than two to reconcile.
@Entity()
@Unique("UQ_project_ses_assessment_target", [
  "scope",
  "targetId",
  "sourceDocumentRefId",
  "sourceDocumentVersion",
])
@Index(["recordId"])
@Index(["projectRefId", "rating"])
export class ProjectSesAssessment extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  assessmentId: string;

  // The register record being reviewed. This is the link that makes a verdict legible as
  // "rated against V1.2".
  @Column({ type: "uuid" })
  recordId: string;

  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "enum", enum: AssessmentScope, array: false })
  scope: AssessmentScope;

  // The riskId or indicatorId rated. Null when scope is RECORD.
  //
  // Part of the unique key, where it is null for exactly one row per source document version -
  // Postgres treats nulls as distinct in a UNIQUE constraint, so the record-scope row is
  // de-duplicated by the service rather than by the index. See the migration.
  @Column({ type: "uuid", nullable: true })
  targetId?: string;

  // Null on a RECORD-scope row: the Remarks box is a note, not a verdict.
  @Column({ type: "enum", enum: AssessmentRating, array: false, nullable: true })
  rating?: AssessmentRating;

  // Risk scope only: the certifier's own significance for the risk, in the same vocabulary
  // the developer rated it in, so the register can show where the two disagree. Kept apart
  // from rating rather than widening that enum - pass/fail against an indicator's criteria
  // and how serious a risk is are different judgements, and one column holding both could
  // not be charted as either.
  @Column({ type: "enum", enum: RiskSignificance, array: false, nullable: true })
  significance?: RiskSignificance;

  @Column({ type: "text", nullable: true })
  comment?: string;

  @Column({ type: "enum", enum: SesSourceReportType, array: false })
  sourceReportType: SesSourceReportType;

  // The verification report this verdict was filed with, and its version. Together with scope
  // and targetId these make the row idempotent under a re-submit of the same version, and
  // distinct under a genuinely new one.
  @Column({ type: "bigint" })
  sourceDocumentRefId: number;

  @Column({ type: "int" })
  sourceDocumentVersion: number;

  @Column({ type: "text", nullable: true })
  assessedBy?: string;

  @Column({ type: "bigint", nullable: true })
  assessedByCompanyId?: number;

  @Column({ type: "bigint" })
  assessedTime: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
