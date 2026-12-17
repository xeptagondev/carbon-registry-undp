import { Entity, Column, PrimaryGeneratedColumn, Index } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import { AssessmentRating, SesItemOrigin } from "../enum/project.ses.enum";

// One monitoring indicator and the value reported against it this period: Section C of a risk
// card. THE REGISTER'S FACT ROW - almost every chart and count the Risk Register will draw is
// an aggregate over this table.
//
// THE PERIOD'S VALUE LIVES HERE, not in a separate entry table. The client's ER splits
// MonitoringEntry out, which is the right shape when one indicator accumulates entries over
// time. It is not this shape: each record holds exactly one period and there is no
// carry-forward, so an indicator row and its entry are strictly 1:1 and splitting them buys a
// join and nothing else. If carry-forward is ever added, a priorIndicatorId column links the
// periods without reshaping anything.
//
// HANGS OFF THE RISK, not the measure. The form lists indicators under the risk; measureId is
// kept and nullable so the client's indicator-to-measure association stays available to anyone
// who wants it, without forcing a developer to attribute every indicator to one measure.
@Entity()
@Index(["riskId", "seq"])
@Index(["recordId"])
@Index(["projectRefId"])
@Index(["profileIndicatorCode"])
export class ProjectSesIndicator extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  indicatorId: string;

  @Column({ type: "uuid" })
  riskId: string;

  // Optional scoping to one of the risk's measures.
  @Column({ type: "uuid", nullable: true })
  measureId?: string;

  @Column({ type: "uuid" })
  recordId: string;

  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "int" })
  seq: number;

  @Column({ type: "enum", enum: SesItemOrigin, array: false })
  origin: SesItemOrigin;

  @Column({ type: "varchar", nullable: true })
  profileIndicatorCode?: string;

  @Column({ type: "text" })
  text: string;

  // Both snapshotted from the profile, and disabled on the form for a Profile indicator: the
  // unit decides how the value is read, so letting a developer change it would make the stored
  // value unintelligible against its own criteria bands.
  @Column({ type: "enum", enum: RiskIndicatorUnit, array: false, nullable: true })
  unit?: RiskIndicatorUnit;

  @Column({ type: "enum", enum: RiskIndicatorType, array: false, nullable: true })
  type?: RiskIndicatorType;

  // Free text, as on the template: real targets read "100%", "All affected groups".
  @Column({ type: "text", nullable: true })
  target?: string;

  @Column({ type: "text", nullable: true })
  baseline?: string;

  // Snapshot of the profile's scoring bands, shown read-only beside the indicator and used by
  // the certifier to rate it. A snapshot because a revised band would otherwise re-score a
  // verdict that was already given. NOT a rating itself.
  @Column({ type: "jsonb", nullable: true })
  criteria?: { fail: string; needsWork?: string; pass: string };

  @Column({ type: "text", nullable: true })
  meansOfVerification?: string;

  @Column({ type: "text", nullable: true })
  dataSource?: string;

  @Column({ type: "text", nullable: true })
  responsibility?: string;

  // sex | age | tenure | ... - what the reported value is broken down by.
  @Column("varchar", { array: true, nullable: true })
  disaggregation?: string[];

  // Free text, because real reported values are prose as often as numbers: "22% (164 of 738
  // farmers geolocated)" is a truthful answer and "22" is not.
  @Column({ type: "text", nullable: true })
  valueThisPeriod?: string;

  // The number parsed out of valueThisPeriod when the unit is %, # or Ratio. Charts and
  // thresholds read this; nothing writes it by hand. Null when the unit is Text or Yes/No, or
  // when no number could be parsed - which is a real answer, not a zero.
  @Column({ type: "numeric", nullable: true })
  valueNumeric?: number;

  // The developer's own rating of their value against the bands above. Distinct from the
  // certifier's verdict, which is a different author reviewing a different report and lives in
  // project_ses_assessment.
  @Column({ type: "enum", enum: AssessmentRating, array: false, nullable: true })
  selfRating?: AssessmentRating;

  @Column({ type: "uuid", nullable: true })
  reviewQueueEntryId?: string;

  // The certifier's verdict on this indicator.
  //
  // project_ses_assessment remains the system of record and keeps one row per verification
  // report version, so a re-submitted report never erases the verdict the first one carried.
  // These four columns are a cache of its newest Indicator-scope row, written in the same
  // transaction, so the register and anything reading an indicator get the current verdict
  // from a plain select with no join and no version to resolve. Null means not yet reviewed,
  // which is deliberately distinct from reviewed and rated NotAssessed.
  @Column({ type: "enum", enum: AssessmentRating, nullable: true })
  vvbRating?: AssessmentRating;

  @Column({ type: "text", nullable: true })
  vvbComment?: string;

  @Column({ type: "text", nullable: true })
  verifiedBy?: string;

  @Column({ type: "bigint", nullable: true })
  verifiedTime?: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
