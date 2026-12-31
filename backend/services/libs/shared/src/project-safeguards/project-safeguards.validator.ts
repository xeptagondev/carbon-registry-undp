import { HttpException, HttpStatus } from "@nestjs/common";

import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import {
  AssessmentRating,
  EvidenceDocType,
  EvidenceProducer,
  EvidenceVisibility,
  MeasureStatus,
  MeasureTiming,
  SesItemOrigin,
  SesRiskCategorySource,
  SesRiskState,
} from "../enum/project.ses.enum";
import { isValidRiskRating } from "../constants/risk.significance.matrix";
import { isScriptUrl } from "../util/safe-link";
import {
  SesRegisterPayload,
  SesVerificationPayload,
} from "../dto/project.safeguards.payload";
import {
  ITEM_DESCRIPTION_MAX_LENGTH,
} from "../dto/risk.profile.item.write.dto";

// Submit-time validation of the safeguards payload.
//
// WHY THIS EXISTS AT ALL. A report arrives as BaseDocumentDto.data, typed `any`; the nested
// steps never reach class-validator, so nothing between a hand-rolled API call and the database
// checks that an impact is 1-5 or that a significance is one of four words. Until now that cost
// nothing, because the untyped steps only ever landed in jsonb nobody queried. The register is
// different: these values become enum columns, aggregates and chart axes, and one row carrying
// "VeryHigh" or an impact of 11 is a row every reader has to defend against forever.
//
// Deliberately NOT a schema validator. It rejects values that cannot be stored or cannot be
// aggregated, and accepts everything else - a half-filled register is a legitimate submission
// and so is one with no risks at all. The job is to keep the register queryable, not to enforce
// a reporting policy the form already states.
//
// Postgres would reject a bad enum value anyway, with a 500 and a constraint name. Doing it here
// turns that into a 400 naming the field, which is the difference between a developer fixing
// their form and a developer filing a ticket.
export class ProjectSafeguardsValidator {
  private static reject(message: string): never {
    throw new HttpException(message, HttpStatus.BAD_REQUEST);
  }

  // Absent and empty both pass: a field a developer left alone is not an error.
  private static assertEnum<T extends Record<string, string>>(
    value: unknown,
    allowed: T,
    label: string
  ): void {
    if (value === undefined || value === null || value === "") return;

    const values = Object.values(allowed) as string[];
    if (typeof value !== "string" || !values.includes(value)) {
      this.reject(`Invalid ${label} "${String(value)}". Expected one of: ${values.join(", ")}.`);
    }
  }

  private static assertRating(value: unknown, label: string): void {
    if (value === undefined || value === null) return;
    if (!isValidRiskRating(value)) {
      this.reject(`Invalid ${label} "${String(value)}". Expected an integer from 1 to 5.`);
    }
  }

  // Text a developer typed as "Other" is queued for the registry to add to the sector template,
  // so it is held to the same caps as the template item it may become. Library rows carry the
  // template's own wording and are not checked here.
  private static assertMaxLength(value: unknown, max: number, label: string): void {
    if (typeof value === "string" && value.trim().length > max) {
      this.reject(`${label} must be ${max} characters or fewer.`);
    }
  }

  // Validates the Monitoring Report's register. Throws on the first problem found, naming the
  // risk by the number the developer sees on their own form rather than by array index.
  static validateRegister(payload: SesRegisterPayload | undefined | null): void {
    if (!payload) return;

    this.assertEnum(payload.overallRiskCategory, OverallRiskCategory, "overall risk category");
    this.assertEnum(
      payload.riskCategorySource,
      SesRiskCategorySource,
      "risk category source"
    );

    const risks = Array.isArray(payload.risks) ? payload.risks : [];

    risks.forEach((risk, index) => {
      const where = `risk ${index + 1}`;

      this.assertEnum(risk?.origin, SesItemOrigin, `${where} origin`);
      this.assertEnum(risk?.state, SesRiskState, `${where} state`);
      this.assertEnum(risk?.significance, RiskSignificance, `${where} significance`);
      this.assertRating(risk?.impact, `${where} impact`);
      this.assertRating(risk?.probability, `${where} probability`);

      // A typed activity has no library code.
      if (!risk?.profileActivityCode) {
        this.assertMaxLength(risk?.activityText, ITEM_DESCRIPTION_MAX_LENGTH, `${where} activity`);
      }
      if (risk?.origin === SesItemOrigin.CUSTOM) {
        this.assertMaxLength(risk?.statement, ITEM_DESCRIPTION_MAX_LENGTH, `${where} text`);
      }

      if (risk?.sesStandards !== undefined && risk?.sesStandards !== null) {
        if (!Array.isArray(risk.sesStandards)) {
          this.reject(`${where} SES standards must be a list.`);
        }
        risk.sesStandards.forEach((standard) =>
          this.assertEnum(standard, SesStandard, `${where} SES standard`)
        );
      }

      const measures = Array.isArray(risk?.measures) ? risk.measures : [];
      measures.forEach((measure, measureIndex) => {
        const measureWhere = `${where} measure ${measureIndex + 1}`;
        this.assertEnum(measure?.origin, SesItemOrigin, `${measureWhere} origin`);
        this.assertEnum(measure?.timing, MeasureTiming, `${measureWhere} timing`);
        this.assertEnum(measure?.status, MeasureStatus, `${measureWhere} status`);
        if (measure?.origin === SesItemOrigin.CUSTOM) {
          this.assertMaxLength(measure?.text, ITEM_DESCRIPTION_MAX_LENGTH, `${measureWhere} text`);
        }
        this.validateEvidence(measure?.evidence, measureWhere);
      });

      const indicators = Array.isArray(risk?.indicators) ? risk.indicators : [];
      indicators.forEach((indicator, indicatorIndex) => {
        const indicatorWhere = `${where} indicator ${indicatorIndex + 1}`;
        this.assertEnum(indicator?.origin, SesItemOrigin, `${indicatorWhere} origin`);
        this.assertEnum(indicator?.unit, RiskIndicatorUnit, `${indicatorWhere} unit`);
        this.assertEnum(indicator?.type, RiskIndicatorType, `${indicatorWhere} type`);
        if (indicator?.origin === SesItemOrigin.CUSTOM) {
          this.assertMaxLength(
            indicator?.text,
            ITEM_DESCRIPTION_MAX_LENGTH,
            `${indicatorWhere} text`
          );
        }
        this.assertEnum(
          indicator?.selfRating,
          AssessmentRating,
          `${indicatorWhere} self rating`
        );

        // A measureSeq pointing at a measure that is not in the payload would silently produce
        // an indicator scoped to nothing, which reads on the register as "not attributed" - the
        // same as sending no measureSeq at all, but arrived at by a bug.
        if (indicator?.measureSeq !== undefined && indicator?.measureSeq !== null) {
          const seq = indicator.measureSeq;
          if (
            typeof seq !== "number" ||
            !Number.isInteger(seq) ||
            seq < 1 ||
            seq > measures.length
          ) {
            this.reject(
              `${indicatorWhere} is scoped to measure ${String(seq)}, which ${where} does not have.`
            );
          }
        }

        this.validateEvidence(indicator?.evidence, indicatorWhere);
      });

      this.validateEvidence(risk?.evidence, where);
    });
  }

  private static validateEvidence(evidence: unknown, where: string): void {
    if (evidence === undefined || evidence === null) return;
    if (!Array.isArray(evidence)) {
      this.reject(`${where} evidence must be a list.`);
    }

    evidence.forEach((item: any, index: number) => {
      const evidenceWhere = `${where} evidence ${index + 1}`;
      this.assertEnum(item?.docType, EvidenceDocType, `${evidenceWhere} document type`);
      this.assertEnum(item?.producedBy, EvidenceProducer, `${evidenceWhere} producer`);
      this.assertEnum(item?.visibility, EvidenceVisibility, `${evidenceWhere} visibility`);
      // The link is free text (not always a URL), so only script schemes are refused.
      if (isScriptUrl(item?.externalUrl) || isScriptUrl(item?.storageKey)) {
        this.reject(`${evidenceWhere} link must be a web address.`);
      }
    });
  }

  // Validates the Verification Report's verdicts.
  static validateVerification(payload: SesVerificationPayload | undefined | null): void {
    if (!payload) return;

    const ratings = Array.isArray(payload.indicatorRatings) ? payload.indicatorRatings : [];

    ratings.forEach((entry, index) => {
      const where = `indicator rating ${index + 1}`;
      this.assertEnum(entry?.rating, AssessmentRating, `${where}`);

      // A rating with no target cannot be attached to anything, and silently dropping it would
      // tell the certifier their verdict was recorded when it was not.
      if (entry?.rating && !entry?.indicatorId) {
        this.reject(`${where} names no indicator.`);
      }
    });

    const reviews = Array.isArray(payload.riskReviews) ? payload.riskReviews : [];

    reviews.forEach((entry, index) => {
      const where = `risk review ${index + 1}`;
      this.assertEnum(entry?.significance, RiskSignificance, `${where}`);

      if (entry?.significance && !entry?.riskId) {
        this.reject(`${where} names no risk.`);
      }
    });
  }
}
