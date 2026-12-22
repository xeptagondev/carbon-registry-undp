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

// Is the register locked? On this report there is only one thing to ask: a legacy report has
// no register to fill in, and a submitted one is read back rather than rewritten.
export const isReadOnly = (mode: SafeguardsFormMode, notApplicable?: boolean): boolean =>
  !!notApplicable || mode !== 'edit';

// Spread onto a Form.Item to make it mandatory while the register is being filled in. Nothing
// is required when read-only - which covers a legacy report with no safeguards section, so those
// can still be submitted. Rejects blank strings and empty arrays, not just undefined.
export const requiredWhenEditing = (readOnly: boolean, message: string) =>
  readOnly
    ? {}
    : {
        required: true,
        rules: [
          {
            validator: async (_rule: unknown, value: unknown) => {
              const empty =
                value === undefined ||
                value === null ||
                (typeof value === 'string' && value.trim() === '') ||
                (Array.isArray(value) && value.length === 0);
              if (empty) throw new Error(message);
            },
          },
        ],
      };

// For a Form.List: at least one entry while editing.
export const atLeastOneWhenEditing = (readOnly: boolean, message: string) =>
  readOnly
    ? []
    : [
        {
          validator: async (_rule: unknown, items: unknown[]) => {
            if (!items || items.length === 0) throw new Error(message);
          },
        },
      ];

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

// Clears the fields that depended on a dropdown the user just changed. Paths are absolute
// (form.setFieldValue has no notion of "relative to this Form.List row"). Snapshots are cleared
// too: they describe the item that was picked before, not the one picked now.
// Cap on text typed as "Other" - activity, risk, measure or indicator alike. It is queued for the registry to add to the sector template,
// so it is held to that template's own limits (the server rejects anything longer).
export const OTHER_ITEM_MAX_LENGTH = 200;

export const clearDependents = (
  form: { setFieldValue: (path: (string | number)[], value: unknown) => void },
  base: (string | number)[],
  fields: string[]
) => fields.forEach((field) => form.setFieldValue([...base, field], undefined));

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
      })),
    })),
  } as SafeguardsFormFields;
};

export const toSectorLabel = (sector?: string): string | undefined =>
  sector ? INF_SECTOR[sector] ?? sector : undefined;
