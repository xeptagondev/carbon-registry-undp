import { Entity, Column, PrimaryGeneratedColumn, Index } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import { SesItemOrigin, SesRiskState } from "../enum/project.ses.enum";

// One safeguards risk a project reported for one monitoring period: Section A of a risk card.
//
// SNAPSHOT, NOT A REFERENCE. A Profile-origin risk stores the template's codes AND the text
// those codes resolved to at submit time. Template versions get superseded and their wording
// revised; a submitted report has to keep reading as it was written, which is the same
// copy-on-write stance the template itself takes when a draft is opened. The codes are what
// makes cross-period and cross-project grouping possible; the text is what makes the report
// honest. Custom-origin risks carry no codes - the developer typed them - which is why trends
// work for profile-sourced risks and not for custom ones.
//
// seq is the "Risk 1" number on the form, 1-based and stable within the record.
@Entity()
@Index(["recordId", "seq"])
@Index(["projectRefId"])
@Index(["profileRiskCode"])
@Index(["significance"])
export class ProjectSesRisk extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  riskId: string;

  @Column({ type: "uuid" })
  recordId: string;

  // Denormalised from the record so the portfolio feed can filter risks by project without
  // joining, which is the register's single most common read.
  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "int" })
  seq: number;

  @Column({ type: "enum", enum: SesItemOrigin, array: false })
  origin: SesItemOrigin;

  // Codes within the record's pinned template version. Both null when origin is CUSTOM.
  @Column({ type: "varchar", nullable: true })
  profileRiskCode?: string;

  @Column({ type: "varchar", nullable: true })
  profileActivityCode?: string;

  // The project activity this risk arises from, and the risk statement itself. Snapshots:
  // never rewritten, including when the template's wording changes.
  @Column({ type: "text", nullable: true })
  activityText?: string;

  @Column({ type: "text" })
  statement: string;

  // Copied from the profile for a Profile risk, chosen by the developer for a Custom one. Read
  // only as a whole and never joined, so an array beats a child table - the same call the
  // template's own risk row makes.
  @Column({ type: "enum", enum: SesStandard, array: true, nullable: true })
  sesStandards?: SesStandard[];

  // Both 1-5 as rated on the form. Nullable because an unrated risk is a real state the form
  // allows and the register must be able to show as unrated.
  @Column({ type: "int", nullable: true })
  impact?: number;

  @Column({ type: "int", nullable: true })
  probability?: number;

  // What the impact x probability matrix proposed, stored alongside the developer's own choice.
  // ADVISORY: it never prefilled the field. Keeping both is what lets the register show where a
  // developer deliberately departed from the grid, which is a reviewable judgement rather than
  // an error.
  @Column({ type: "enum", enum: RiskSignificance, array: false, nullable: true })
  suggestedSignificance?: RiskSignificance;

  // The developer's choice. Null renders as "Not rated" - deliberately not defaulted to Low.
  @Column({ type: "enum", enum: RiskSignificance, array: false, nullable: true })
  significance?: RiskSignificance;

  // "Why this rating?" - the justification for the significance above, and the first thing a
  // certifier reads when the choice departs from the suggestion.
  @Column({ type: "text", nullable: true })
  rationale?: string;

  // Only ACTIVE risks roll up into the record's derived risk category.
  @Column({
    type: "enum",
    enum: SesRiskState,
    array: false,
    default: SesRiskState.ACTIVE,
  })
  state: SesRiskState;

  // Set when a CUSTOM risk was enqueued for the registry to fold into the sector library.
  @Column({ type: "uuid", nullable: true })
  reviewQueueEntryId?: string;

  // The certifier's latest verdict on this risk - the client ER's ProjectRisk
  // .validatorReview - denormalised here so a list read never has to join
  // project_ses_assessment to show it. project_ses_assessment stays the source of truth
  // and keeps every verification version's verdict; these four columns are a cache of its
  // newest Risk-scope row, kept in step by the write path whenever a verification report
  // reviews this risk. Null until a certifier has rated it at all.
  @Column({ type: "enum", enum: RiskSignificance, array: false, nullable: true })
  validatorSignificance?: RiskSignificance;

  @Column({ type: "text", nullable: true })
  validatorComment?: string;

  @Column({ type: "text", nullable: true })
  validatedBy?: string;

  @Column({ type: "bigint", nullable: true })
  validatedTime?: number;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
