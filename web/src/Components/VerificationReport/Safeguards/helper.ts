import moment from 'moment';

import { INF_SECTOR } from '../../AddNewProgramme/ProgrammeCreationComponent';
import { RiskSignificance, OTHER_OPTION, SesItemOrigin, MeasureTiming, MEASURE_RESPONSIBLE_OPTIONS } from '../../../Definitions/Enums/projectSafeguards';
import {
  SafeguardsProfile,
  SafeguardsRiskFields,
  SafeguardsFormFields,
  SafeguardsRegisterPayload,
  SafeguardsFormMode,
} from './interface';

// Logic for this report's safeguards register. The other report keeps its own copy.

// The certifier's verdict fields exist at all. A legacy monitoring report carried no register,
// so there is nothing on the page to rate.
export const showVerifierFields = (notApplicable?: boolean): boolean => !notApplicable;

// ...and are the certifier's to fill, rather than a filed verdict being read back.
export const isVerifierEditable = (
  mode: SafeguardsFormMode,
  notApplicable?: boolean
): boolean => showVerifierFields(notApplicable) && mode === 'edit';

// Asked of the PDD's screening object by three different reports, so it lives in Utils rather
// than in any one of them - see there for why one definition matters.
export { hasSafeguardsScreening } from '../../../Utils/safeguardsScreening';

// The impact x probability grid, mirroring
// backend/services/libs/shared/src/constants/risk.significance.matrix.ts.
//
// ADVISORY ONLY, and shown as a hint beside the field rather than written into it. The backend
// computes and stores its own suggestion independently; this copy exists so the developer sees
// what the grid says while they are choosing, not so the client decides anything. Kept in step by
// hand for the same reason the enums are - and if the two ever disagree, the backend's is what
// lands on the record.
//
// AWAITING CLIENT SIGN-OFF, like its backend twin.
export const suggestSignificance = (
  impact?: number,
  probability?: number
): RiskSignificance | undefined => {
  if (!impact || !probability) return undefined;
  if (!Number.isInteger(impact) || !Number.isInteger(probability)) return undefined;
  if (impact < 1 || impact > 5 || probability < 1 || probability > 5) return undefined;

  const score = impact * probability;

  if ((impact === 5 && probability >= 3) || score >= 20) return RiskSignificance.HIGH;
  if (impact === 5 || (score >= 12 && score <= 19) || (impact >= 4 && probability >= 3)) {
    return RiskSignificance.SUBSTANTIAL;
  }
  if (score >= 6 && score <= 11) return RiskSignificance.MODERATE;

  return RiskSignificance.LOW;
};

// ----------------------------------------------------------------- profile lookups

// The risks the registry filed under one activity. An empty activity selection offers every
// risk, so a developer who has not chosen an activity yet is not shown an empty list.
export const risksForActivity = (profile: SafeguardsProfile | undefined, activityCode?: string) => {
  const risks = profile?.risks ?? [];
  if (!activityCode) return risks;
  // An activity the developer typed has no library risks under it by definition, so the list
  // empties and Other is the only thing left to choose.
  if (activityCode === OTHER_OPTION) return [];
  return risks.filter((risk) => risk.activityCode === activityCode);
};

// The measures the registry suggested for a chosen risk, in code order.
export const measuresForRisk = (profile: SafeguardsProfile | undefined, riskCode?: string) => {
  if (!profile || !riskCode || riskCode === OTHER_OPTION) return [];
  const risk = profile.risks.find((r) => r.code === riskCode);
  if (!risk) return [];
  return risk.measureCodes
    .map((code) => profile.measures.find((m) => m.code === code))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
};

// The indicators the registry suggested for a chosen risk, in the registry's own order - the
// first is the one pre-selected, which is why this does not sort.
export const indicatorsForRisk = (profile: SafeguardsProfile | undefined, riskCode?: string) => {
  if (!profile || !riskCode || riskCode === OTHER_OPTION) return [];
  const risk = profile.risks.find((r) => r.code === riskCode);
  if (!risk) return [];
  return risk.indicatorCodes
    .map((code) => profile.indicators.find((i) => i.code === code))
    .filter((i): i is NonNullable<typeof i> => Boolean(i));
};

// Every other indicator the sector's profile carries, for when none of the ones suggested for
// this risk fit - a developer picks from the library before typing one of their own. Excludes
// whatever indicatorsForRisk already offered, so nothing is listed twice.
export const otherIndicatorsForSector = (
  profile: SafeguardsProfile | undefined,
  riskCode?: string
) => {
  if (!profile) return [];
  const suggestedCodes = new Set(indicatorsForRisk(profile, riskCode).map((i) => i.code));
  return profile.indicators.filter((i) => !suggestedCodes.has(i.code));
};

export const findProfileRisk = (profile: SafeguardsProfile | undefined, riskCode?: string) =>
  riskCode && riskCode !== OTHER_OPTION
    ? profile?.risks.find((r) => r.code === riskCode)
    : undefined;

export const findProfileIndicator = (
  profile: SafeguardsProfile | undefined,
  indicatorCode?: string
) =>
  indicatorCode && indicatorCode !== OTHER_OPTION
    ? profile?.indicators.find((i) => i.code === indicatorCode)
    : undefined;

// ----------------------------------------------------------------- submit

const isCustom = (code?: string) => !code || code === OTHER_OPTION;

// Turns one Upload fileList or stored key into the storage key the API expects. Antd's Upload
// gives an array of objects while editing and a string once read back from a saved report, so
// both shapes arrive here.
const toStoredValue = (value: any): string | undefined => {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const first = value[0];
    if (!first) return undefined;
    if (typeof first === 'string') return first;
    return first.url ?? first.response ?? first.thumbUrl ?? first.name;
  }
  return undefined;
};

// Maps the form's fields onto the API payload.
//
// The "Other" sentinel is resolved here rather than in each picker: a code becomes
// origin: Profile plus that code, and OTHER_OPTION becomes origin: Custom plus the free text the
// developer typed. Everything the backend snapshots - the risk statement, the measure wording,
// the indicator's unit and criteria bands - is read out of the profile at this point, so a
// submitted report carries the words it was written against even after the template is revised.
export const mapFieldsToPayload = (
  values: SafeguardsFormFields,
  profile: SafeguardsProfile | undefined,
  extras: { riskCategorySource?: any } = {}
): SafeguardsRegisterPayload => {
  const risks = (values.risks ?? []).map((risk: SafeguardsRiskFields) => {
    const profileRisk = findProfileRisk(profile, risk.riskCode);
    const activity = profile?.activities.find((a) => a.code === risk.activityCode);
    const custom = isCustom(risk.riskCode);
    const activityCustom = isCustom(risk.activityCode);

    const measures = (risk.measures ?? []).map((measure) => {
      const profileMeasure = measuresForRisk(profile, risk.riskCode).find(
        (m) => m.code === measure.measureCode
      );
      const measureCustom = isCustom(measure.measureCode);

      return {
        origin: measureCustom ? SesItemOrigin.CUSTOM : SesItemOrigin.PROFILE,
        profileMeasureCode: measureCustom ? undefined : measure.measureCode,
        text: measureCustom ? measure.customText ?? '' : profileMeasure?.description ?? '',
        // responsibleEntity is a varchar, so the developer's own wording goes straight into it
        // when Other was picked - no second column needed, unlike timing below.
        // MEASURE_RESPONSIBLE_OPTIONS' Other entry is the literal string 'Other', not the
        // OTHER_OPTION sentinel the profile pickers use - this list carries no profile codes.
        responsibleEntity:
          measure.responsibleEntity === 'Other'
            ? measure.customResponsibleEntity ?? ''
            : measure.responsibleEntity,
        timing: measure.timing,
        // timing is a fixed enum and cannot hold free text - customTiming carries it instead,
        // and only when timing is actually Other, so a stale value left over from an earlier
        // pick never lands on a row that didn't ask for it.
        customTiming: measure.timing === MeasureTiming.OTHER ? measure.customTiming : undefined,
        budgetRef: measure.budgetRef,
        status: measure.status,
      };
    });

    const indicators = (risk.indicators ?? []).map((indicator) => {
      const profileIndicator = findProfileIndicator(profile, indicator.indicatorCode);
      const indicatorCustom = isCustom(indicator.indicatorCode);

      return {
        origin: indicatorCustom ? SesItemOrigin.CUSTOM : SesItemOrigin.PROFILE,
        profileIndicatorCode: indicatorCustom ? undefined : indicator.indicatorCode,
        measureSeq: indicator.measureSeq,
        text: indicatorCustom
          ? indicator.customText ?? ''
          : profileIndicator?.description ?? '',
        // Snapshotted from the profile, not from the disabled field: a disabled Select does not
        // always round-trip its value, and the unit decides how the stored value is read.
        unit: indicatorCustom ? indicator.unit : profileIndicator?.unit,
        type: indicatorCustom ? undefined : profileIndicator?.type,
        target: indicator.target,
        criteria: indicatorCustom ? undefined : profileIndicator?.criteria,
        meansOfVerification: indicator.meansOfVerification,
        valueThisPeriod: indicator.valueThisPeriod,
        selfRating: indicator.selfRating,
        // A link, not a file - the safeguards step cites where a value came from rather than
        // holding a copy, so there is no storageKey to send.
        evidence: indicator.evidenceUrl
            ? [
                {
                  externalUrl: indicator.evidenceUrl,
                  evidenceDate: indicator.evidenceDate
                    ? new Date(indicator.evidenceDate).getTime()
                    : undefined,
                  producedBy: indicator.producedBy,
                  visibility: indicator.visibility,
                },
              ]
            : undefined,
      };
    });

    return {
      origin: custom ? SesItemOrigin.CUSTOM : SesItemOrigin.PROFILE,
      profileRiskCode: custom ? undefined : risk.riskCode,
      profileActivityCode: activityCustom ? undefined : risk.activityCode,
      // The snapshot either way: a library activity's published name, or the developer's own
      // wording. The backend tells the two apart by whether a code came with it.
      activityText: activityCustom ? risk.customActivityText ?? '' : activity?.name,
      statement: custom ? risk.customText ?? '' : profileRisk?.description ?? '',
      sesStandards: custom ? risk.sesStandards : profileRisk?.sesStandards,
      impact: risk.impact,
      probability: risk.probability,
      significance: risk.significance,
      rationale: risk.rationale,
      measures,
      indicators,
    };
  });

  return {
    // Sent for completeness; the backend takes the sector from the project record regardless.
    sector: values.sector,
    overallRiskCategory: values.overallRiskCategory,
    riskCategorySource: extras.riskCategorySource,
    screeningDocument: (() => {
      const key = toStoredValue(values.screeningDocument);
      return key ? [key] : undefined;
    })(),
    templateId: profile?.templateId,
    templateVersionId: profile?.templateVersionId,
    templateVersionNumber: profile?.templateVersionNumber,
    profileAvailable: profile?.profileAvailable === true,
    risks,
  };
};

// ----------------------------------------------------------------- read back

// Turns a saved register back into form fields, for VIEW and EDIT and for the Verification
// Report's read-only rendering.
//
// Reads the SNAPSHOT text, not the profile, so a report opened after the template was revised
// still shows the words it was written against. A Custom row's own wording goes into customText
// with the picker set to the Other sentinel, which is how the developer entered it.
export const mapRegisterToFields = (record: any): SafeguardsFormFields | undefined => {
  if (!record) return undefined;

  return {
    sector: record.sector,
    overallRiskCategory: record.overallRiskCategory,
    screeningDocument: record.screeningDocument?.storageKey
      ? [
          {
            uid: record.screeningDocument.evidenceId,
            name:
              record.screeningDocument.title ??
              decodeURIComponent(
                String(record.screeningDocument.storageKey).split('?')[0].split('/').pop() ?? ''
              ),
            status: 'done',
            url: record.screeningDocument.storageKey,
          },
        ]
      : undefined,
    risks: (record.risks ?? []).map((risk: any) => ({
      riskId: risk.riskId,
      // The certifier's verdict, read straight off the risk row. project_ses_assessment
      // keeps the per-version history, but the current verdict is mirrored onto the row it
      // judges, so nothing here resolves a version or indexes into a sorted array.
      validatorRating: risk.validatorSignificance,
      validatorComment: risk.validatorComment,
      // No code but a snapshot means the developer typed the activity; Other is what that
      // looks like in the picker.
      activityCode:
        risk.profileActivityCode ?? (risk.activityText ? OTHER_OPTION : undefined),
      customActivityText: risk.profileActivityCode ? undefined : risk.activityText,
      riskCode: risk.origin === SesItemOrigin.PROFILE ? risk.profileRiskCode : OTHER_OPTION,
      customText: risk.origin === SesItemOrigin.PROFILE ? undefined : risk.statement,
      // The snapshot, so a revised template does not rewrite what was reported.
      statementSnapshot: risk.statement,
      sesStandards: risk.sesStandards ?? [],
      impact: risk.impact,
      probability: risk.probability,
      significance: risk.significance,
      rationale: risk.rationale,
      measures: (risk.measures ?? []).map((measure: any) => ({
        measureCode:
          measure.origin === SesItemOrigin.PROFILE ? measure.profileMeasureCode : OTHER_OPTION,
        customText: measure.origin === SesItemOrigin.PROFILE ? undefined : measure.text,
        textSnapshot: measure.text,
        // A saved value outside the fixed list is a wording the list did not offer at the time -
        // shown back as Other, with the original text preserved rather than lost.
        responsibleEntity: MEASURE_RESPONSIBLE_OPTIONS.some(
          (option) => option.value === measure.responsibleEntity
        )
          ? measure.responsibleEntity
          : measure.responsibleEntity
          ? 'Other'
          : undefined,
        customResponsibleEntity: MEASURE_RESPONSIBLE_OPTIONS.some(
          (option) => option.value === measure.responsibleEntity
        )
          ? undefined
          : measure.responsibleEntity,
        timing: measure.timing,
        customTiming: measure.timing === MeasureTiming.OTHER ? measure.customTiming : undefined,
        budgetRef: measure.budgetRef,
        status: measure.status,
      })),
      indicators: (risk.indicators ?? []).map((indicator: any) => ({
        indicatorId: indicator.indicatorId,
        indicatorCode:
          indicator.origin === SesItemOrigin.PROFILE
            ? indicator.profileIndicatorCode
            : OTHER_OPTION,
        customText: indicator.origin === SesItemOrigin.PROFILE ? undefined : indicator.text,
        textSnapshot: indicator.text,
        unit: indicator.unit,
        target: indicator.target,
        criteria: indicator.criteria,
        meansOfVerification: indicator.meansOfVerification,
        valueThisPeriod: indicator.valueThisPeriod,
        selfRating: indicator.selfRating,
        evidenceUrl: indicator.evidence?.[0]?.externalUrl,
        // antd v4's DatePicker only accepts a moment. The register keeps evidenceDate as a
        // bigint, which Postgres hands back as a string, so it is parsed before conversion -
        // moment(string) would read it as a date format and come back invalid.
        evidenceDate: indicator.evidence?.[0]?.evidenceDate
          ? moment(Number(indicator.evidence[0].evidenceDate))
          : undefined,
        producedBy: indicator.evidence?.[0]?.producedBy,
        visibility: indicator.evidence?.[0]?.visibility,
        // As with the risk verdict above: cached onto the indicator row, not joined.
        vvbRating: indicator.vvbRating,
        vvbComment: indicator.vvbComment,
      })),
    })),
    remarks: record.remarks,
  } as SafeguardsFormFields;
};

// The certifier's verdicts, pulled out of the review form. Only indicators the certifier actually
// rated or commented on are sent - an untouched indicator is "not assessed", and sending a row
// for it would record a verdict nobody gave.
export const mapVerificationToPayload = (values: SafeguardsFormFields) => {
  const indicatorRatings: any[] = [];
  const riskReviews: any[] = [];

  for (const risk of values.risks ?? []) {
    if (risk.riskId && (risk.validatorRating || risk.validatorComment)) {
      riskReviews.push({
        riskId: risk.riskId,
        significance: risk.validatorRating,
        comment: risk.validatorComment,
      });
    }

    for (const indicator of risk.indicators ?? []) {
      if (!indicator.indicatorId) continue;
      if (!indicator.vvbRating && !indicator.vvbComment) continue;
      indicatorRatings.push({
        indicatorId: indicator.indicatorId,
        rating: indicator.vvbRating,
        comment: indicator.vvbComment,
      });
    }
  }

  // The register as the certifier saw it, with every moment flattened to epoch ms first.
  // values is passed through safeClone on its way to the server (submitForm in
  // StepperComponent), and safeClone rebuilds every object as a plain {}: a moment loses its
  // prototype, so JSON.stringify dumps its internals - _d, _i, _f, _pf - instead of calling
  // toJSON. Reviving that husk does not merely give an invalid date, it throws, because the
  // husk still carries _isAMomentObject and moment then reads _d.getTime off an empty object.
  // The monitoring report's own payload mapper converts this same field for the same reason.
  const risks = (values.risks ?? []).map((risk: any) => ({
    ...risk,
    indicators: (risk.indicators ?? []).map((indicator: any) => ({
      ...indicator,
      evidenceDate: indicator.evidenceDate
        ? new Date(indicator.evidenceDate).getTime()
        : undefined,
    })),
  }));

  return {
    // The whole register as the certifier saw it, not just the verdicts. Storing only the
    // verdicts left this document holding bare uuids - "Moderate" against
    // a42e8af5-2709-..., with no way to say what risk that was, what the developer had rated
    // it, or what the indicator measured - so anything reading the verification report had to
    // join back to project_ses_* to render a single line of it. Keeping the register inline
    // makes this document self-contained, the way every other step of this report already is,
    // and reopening it needs no query at all.
    //
    // It is a snapshot on purpose: what was reviewed, as it stood when it was reviewed. The
    // live register remains the source of truth for the register's own history.
    ...values,
    risks,
    remarks: values.remarks,
    // Kept alongside the snapshot, flattened: this is what the server's applyVerification
    // reads to write its assessment rows, and it should not have to walk the risk tree.
    indicatorRatings,
    riskReviews,
  };
};

// A date out of a stored document, whatever shape it was stored in.
//
// Epoch ms is what is written now. A report submitted before that holds a safeClone husk
// instead - {_isAMomentObject: true, _i: "2026-...", _d: {}} - and moment() throws on it
// outright rather than returning an invalid date, because it trusts the flag and reads
// _d.getTime. The original input survives in _i, so it is recovered from there.
const reviveEvidenceDate = (value: any) => {
  if (!value) return undefined;

  const source =
    typeof value === "object" && value._isAMomentObject ? value._i : value;
  if (!source) return undefined;

  const revived = moment(source);
  return revived.isValid() ? revived : undefined;
};

// The inverse: the register as the form wants it, out of what the document stored.
//
// The two derived arrays above are recomputed from the risk tree on every submit, so they are
// dropped here rather than being set as phantom form fields.
export const mapDocumentToFields = (saved: any): SafeguardsFormFields | undefined => {
  if (!saved) return undefined;

  // A verification filed before the register was stored inline carries only the two verdict
  // arrays. Stripping those leaves nothing, and returning that empty husk would render the
  // step blank rather than falling back to the register it actually reviewed - so say so.
  if (!Array.isArray(saved.risks) && !saved.sector) return undefined;

  const fields = { ...saved };
  delete fields.indicatorRatings;
  delete fields.riskReviews;

  return {
    ...fields,
    risks: (fields.risks ?? []).map((risk: any) => ({
      ...risk,
      indicators: (risk.indicators ?? []).map((indicator: any) => ({
        ...indicator,
        // The one field that does not survive the round trip as itself: a moment goes into
        // the document as an ISO string, and antd v4's DatePicker takes only a moment back.
        // Guarded because moment(undefined) is not an empty date - it is right now.
        evidenceDate: reviveEvidenceDate(indicator.evidenceDate),
      })),
    })),
  } as SafeguardsFormFields;
};

// A project stores its sector as the INF vocabulary's SCREAMING_CASE key ("ENERGY"); risk
// profile templates are keyed on the label ("Energy"), and that is also what the register
// stores. Every project sector entering this form goes through here, so the field reads the
// way the INF form shows it and the value submitted already matches the template vocabulary.
//
// A sector read back from a saved register is already a label and falls through unchanged.
export const toSectorLabel = (sector?: string): string | undefined =>
  sector ? INF_SECTOR[sector] ?? sector : undefined;
