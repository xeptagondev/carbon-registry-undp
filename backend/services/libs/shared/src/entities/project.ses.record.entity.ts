import { Entity, Column, PrimaryGeneratedColumn, Index, Unique } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import {
  SesRecordStatus,
  SesRiskCategorySource,
  SesSourceReportType,
} from "../enum/project.ses.enum";

// The header of one project's safeguards risk register, as submitted with one report.
//
// WHY A RELATIONAL PROJECTION AT ALL. Every other report step lives as untyped JSON inside
// DocumentEntity.content, which renders a report perfectly well. It cannot back a risk
// register: you cannot filter a jsonb blob by SES standard, chart significance across
// monitoring periods, or count unverified indicators across a portfolio. These six tables are
// written in the same transaction as the document, from the same payload, and the document
// stays the thing the report renders from.
//
// IMMUTABLE. A record is written at submit and never edited in place. A correction after
// rejection writes a NEW record and supersedes this one, so the register can always show what
// was actually submitted at each step rather than only the last state.
//
// VERSIONING - V{cycleNumber}.{revisionNumber}, e.g. V1.0, V1.1, V2.0. Both numbers are read
// off structures the document layer already maintains rather than invented here:
//   - cycleNumber is ActivityEntity.version. An activity IS one monitoring cycle:
//     addDocument only opens a new one once the previous reached VERIFICATION_REPORT_VERIFIED.
//     Cycle 0 is reserved for a future pre-authorisation (PDD) register, so adding one later
//     needs no renumbering.
//   - revisionNumber is max + 1 within the cycle, allocated under a row lock at submit.
//     Deliberately NOT DocumentEntity.version - 1: the monitoring resubmission branch derives
//     its version without filtering by document type, and a verification report filed under
//     the same activityId can push it, so document versions within a cycle can skip.
// A revision only ever happens as a correction after rejection: FormMode.EDIT is granted on a
// monitoring report at exactly one activity stage, MONITORING_REPORT_REJECTED, so "edit" and
// "resubmit" are the same event and the minor counts corrections.
//
// LEGACY PROJECTS. No migration backfills records for monitoring reports submitted before this
// feature; a record exists only where a developer actually filled the page in. A project
// already on cycle 3 therefore gets V3.0 as its first record and the register shows nothing for
// cycles 1-2, which is correct - safeguards genuinely were not collected then. Readers must
// chart from the rows present rather than from 1..max(cycleNumber). profileAvailable and
// riskCategorySource are what distinguish "not collected" from "collected and empty".
//
// NO FOREIGN KEYS, as everywhere else in this schema; the relationships are service-layer
// convention. Two of the three unique constraints and all indexes are created in
// 1788200000000-ProjectSafeguardsRegister.ts; the partial unique index on isLatest cannot be
// expressed as a decorator and lives only in that migration.
@Entity()
@Unique("UQ_project_ses_record_source_document", ["sourceDocumentRefId", "sourceDocumentVersion"])
@Unique("UQ_project_ses_record_revision", ["projectRefId", "cycleNumber", "revisionNumber"])
@Index(["projectRefId", "sourceReportType"])
@Index(["sector", "derivedRiskCategory"])
export class ProjectSesRecord extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  recordId: string;

  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "bigint", nullable: true })
  companyId?: number;

  // The activity the source document was filed under - ActivityEntity.id, which is a serial
  // integer here and not a uuid. Null only for a PDD-side record, which no UI writes yet.
  @Column({ type: "bigint", nullable: true })
  activityId?: number;

  // Major version: the monitoring cycle, from ActivityEntity.version. 0 is reserved.
  @Column({ type: "int" })
  cycleNumber: number;

  // Minor version: 0-based revision within that cycle. 0 is the first submission.
  @Column({ type: "int", default: 0 })
  revisionNumber: number;

  // "V1.0", "V1.1", "V2.0". Denormalised from the two numbers above so display, export and the
  // register feed never have to recompose it, and so a label shown to a developer in 2026 still
  // reads the same if the composition rule is ever changed.
  @Column({ type: "varchar" })
  versionLabel: string;

  // The revision this one replaces, within the same cycle. Null on a .0 revision.
  @Column({ type: "uuid", nullable: true })
  supersedesRecordId?: string;

  // True on the newest revision of its cycle. Backed by a PARTIAL unique index
  // (projectRefId, cycleNumber) WHERE isLatest, so two live revisions of one cycle cannot
  // exist even under concurrent submits.
  @Column({ type: "boolean", default: true })
  isLatest: boolean;

  @Column({ type: "enum", enum: SesSourceReportType, array: false })
  sourceReportType: SesSourceReportType;

  // DocumentEntity.id - a serial integer, which the document views expose as "refId" and which
  // is what the frontend passes around as a document reference. Named to match that, typed to
  // match the column it points at.
  @Column({ type: "bigint" })
  sourceDocumentRefId: number;

  @Column({ type: "int" })
  sourceDocumentVersion: number;

  // The monitoring period as the report itself states it, which is the developer's numbering
  // and need not agree with cycleNumber on a project whose reports predate this feature.
  @Column({ type: "int", nullable: true })
  monitoringPeriodNo?: number;

  @Column({ type: "bigint", nullable: true })
  periodStart?: number;

  @Column({ type: "bigint", nullable: true })
  periodEnd?: number;

  // Read-only on the form, taken from the project's registered sector: it decides which
  // template was loaded, so letting it be edited here would let the register disagree with the
  // project record about what was screened.
  @Column({ type: "enum", enum: ProjectSectorEnum, array: false })
  sector: ProjectSectorEnum;

  // The template version the register was pinned to. All three null when the sector had no
  // published profile.
  @Column({ type: "uuid", nullable: true })
  templateId?: string;

  @Column({ type: "uuid", nullable: true })
  templateVersionId?: string;

  @Column({ type: "int", nullable: true })
  templateVersionNumber?: number;

  // False when the sector had no template or no published version at submit time. Drives the
  // "no template to load - create your own" banner, and tells the register that every Custom
  // row in this record is a consequence of missing library content rather than a developer
  // choosing to go off-library.
  @Column({ type: "boolean", default: false })
  profileAvailable: boolean;

  @Column({ type: "varchar", nullable: true })
  overallRiskCategory?: OverallRiskCategory;

  @Column({ type: "enum", enum: SesRiskCategorySource, array: false, nullable: true })
  riskCategorySource?: SesRiskCategorySource;

  // Points at a project_ses_evidence row with ownerScope RECORD. Optional by requirement: a
  // project whose PDD predates safeguards screening has no screening document to carry over.
  @Column({ type: "uuid", nullable: true })
  screeningDocumentRefId?: string;

  @Column({ type: "bigint", nullable: true })
  screeningDate?: number;

  // The project's overall safeguards category for this period: the highest rating among its
  // Active risks, where each risk contributes the certifier's rating if it has one and the
  // developer's otherwise. See finalSignificance in constants/risk.significance.matrix.ts -
  // the validator's verdict is final, and which rating counts is stated there once.
  //
  // Written twice: at monitoring submit, off the developer's ratings, and again when a
  // Verification Report files per-risk verdicts, off the final ones. A risk closed during the
  // period does not count - it did not shape the project's category at the end of it.
  //
  // Undefined when no risk was rated at all - which is not the same as Low, and is stored as
  // null so the register can say "not rated" rather than imply a category nobody chose.
  @Column({ type: "varchar", nullable: true })
  derivedRiskCategory?: OverallRiskCategory;

  // Union of the risks' SES standards, computed at submit. Denormalised so the portfolio feed
  // can filter by standard without joining the risk table.
  @Column({ type: "enum", enum: SesStandard, array: true, nullable: true })
  standardsApplied?: SesStandard[];

  @Column({ type: "int", default: 0 })
  riskCount: number;

  @Column({ type: "int", default: 0 })
  measureCount: number;

  @Column({ type: "int", default: 0 })
  indicatorCount: number;

  @Column({
    type: "enum",
    enum: SesRecordStatus,
    array: false,
    default: SesRecordStatus.SUBMITTED,
  })
  status: SesRecordStatus;

  @Column({ type: "text", nullable: true })
  submittedBy?: string;

  @Column({ type: "bigint" })
  submittedTime: number;

  // The certifier's one overall note on this register, cached from the newest Record-scope
  // assessment for the same reason as the per-risk and per-indicator verdicts above: the
  // audit history lives in project_ses_assessment, the current value is read from here.
  @Column({ type: "text", nullable: true })
  remarks?: string;

  @Column({ type: "text", nullable: true })
  remarksBy?: string;

  @Column({ type: "bigint", nullable: true })
  remarksTime?: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
