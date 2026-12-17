import { Entity, Column, PrimaryGeneratedColumn, Index } from "typeorm";
import { EntitySubject } from "./entity.subject";
import { MeasureStatus, MeasureTiming, SesItemOrigin } from "../enum/project.ses.enum";

// One management measure a project reported against one risk: Section B of a risk card.
//
// ONE RISK, NOT MANY. The template models measures as many-to-many - one library measure
// legitimately serves several risks - and that is right there. It is wrong here: the form
// enters a measure inside one risk card, and a project register is a record of what was
// reported where. Two risks that share a library measure are two rows carrying the same
// profileMeasureCode, which analytics group by. That drops a join table and a whole class of
// orphaned-link bugs, at the cost of nothing the register needs.
@Entity()
@Index(["riskId", "seq"])
@Index(["recordId"])
@Index(["projectRefId"])
export class ProjectSesMeasure extends EntitySubject {
  @PrimaryGeneratedColumn("uuid")
  measureId: string;

  @Column({ type: "uuid" })
  riskId: string;

  // Denormalised from the risk, so a record can be read or counted without walking its risks.
  @Column({ type: "uuid" })
  recordId: string;

  @Column({ type: "varchar" })
  projectRefId: string;

  @Column({ type: "int" })
  seq: number;

  @Column({ type: "enum", enum: SesItemOrigin, array: false })
  origin: SesItemOrigin;

  @Column({ type: "varchar", nullable: true })
  profileMeasureCode?: string;

  // Snapshot of the measure's wording, for the same reason the risk statement is one.
  @Column({ type: "text" })
  text: string;

  @Column({ type: "text", nullable: true })
  responsibleEntity?: string;

  @Column({ type: "enum", enum: MeasureTiming, array: false, nullable: true })
  timing?: MeasureTiming;

  // The schedule in the developer's own words, set only when timing is MeasureTiming.OTHER.
  // timing is a fixed Postgres enum and cannot itself hold free text, so this is where it goes.
  @Column({ type: "text", nullable: true })
  customTiming?: string;

  @Column({ type: "text", nullable: true })
  budgetRef?: string;

  @Column({
    type: "enum",
    enum: MeasureStatus,
    array: false,
    default: MeasureStatus.PLANNED,
  })
  status: MeasureStatus;

  // Set when a CUSTOM measure was enqueued for the registry's review queue. The "Other" path on
  // the form is the queue's only producer.
  @Column({ type: "uuid", nullable: true })
  reviewQueueEntryId?: string;

  @Column({ type: "bigint" })
  createdTime: number;

  @Column({ type: "text", nullable: true })
  createdBy?: string;

  @Column({ type: "bigint" })
  updatedTime: number;

  @Column({ type: "text", nullable: true })
  updatedBy?: string;
}
