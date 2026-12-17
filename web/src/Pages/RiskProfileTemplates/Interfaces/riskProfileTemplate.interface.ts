/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  RiskIndicatorType,
  RiskIndicatorUnit,
  RiskProfileItemStatus,
  RiskProfileItemType,
  RiskProfileReviewStatus,
  RiskProfileVersionStatus,
  SesStandard,
} from "../../../Definitions/Enums/riskProfileTemplate";

export interface RiskProfileTemplateRow {
  templateId: string;
  sector: string;
  activeVersionId?: string;
  activeVersionNumber?: number;
  draftVersionId?: string;
  draftVersionNumber?: number;
  nextActivitySeq: number;
  nextRiskSeq: number;
  nextMeasureSeq: number;
  nextIndicatorSeq: number;
}

export interface RiskProfileVersion {
  versionId: string;
  templateId: string;
  versionNumber: number;
  status: RiskProfileVersionStatus;
  releaseNote?: string;
  clonedFromVersionId?: string;
  lastSavedTime?: number;
  lastSavedBy?: string;
  publishedTime?: number;
  publishedBy?: string;
  ledgerTxId?: string;
}

// Fields every item kind has. The per-kind extras follow below; the tabs read them off a
// single row type because the table columns are per-kind anyway.
export interface RiskProfileItemBase {
  id: string;
  templateId: string;
  versionId: string;
  code: string;
  codeSeq: number;
  description: string;
  sortOrder: number;
  status: RiskProfileItemStatus;
  archiveReason?: string;
  archivedBy?: string;
  archivedTime?: number;
  revisedInVersion?: number;
}

// The only kind with a short name beside its description: it is what the activity tab
// and every activity picker display.
export interface RiskProfileActivityRow extends RiskProfileItemBase {
  name: string;
}

export interface RiskProfileRiskRow extends RiskProfileItemBase {
  activityCode: string;
  sesStandards: SesStandard[];
  // Present only on the single-item read, which is what the edit dialog uses.
  measureCodes?: string[];
  indicatorCodes?: string[];
}

export interface RiskProfileIndicatorCriteria {
  fail: string;
  needsWork?: string;
  pass: string;
}

export interface RiskProfileIndicatorRow extends RiskProfileItemBase {
  unit: RiskIndicatorUnit;
  target?: string;
  meansOfVerification?: string[];
  type: RiskIndicatorType;
  criteria: RiskProfileIndicatorCriteria;
  sexDisaggregated?: boolean;
  dataSourceHint?: string;
}

// One option list per kind, from GET item/options - active items only, so an archived
// item is never offered as a new reference.
export interface RiskProfileOption {
  code: string;
  description: string;
  // Activities only.
  name?: string;
  unit?: RiskIndicatorUnit;
  target?: string;
  activityCode?: string;
  type?: RiskIndicatorType;
  criteria?: RiskProfileIndicatorCriteria;
  sexDisaggregated?: boolean;
  dataSourceHint?: string;
}

export interface RiskProfileOptions {
  versionId: string;
  activities: RiskProfileOption[];
  risks: RiskProfileOption[];
  measures: RiskProfileOption[];
  indicators: RiskProfileOption[];
}

export interface RiskProfileDiffEntry {
  itemType: RiskProfileItemType;
  code: string;
  // Activities only.
  name?: string;
  description: string;
  changedFields?: string[];
  archiveReason?: string;
}

// `code`/`args` rather than a rendered string, so the warning is translated in the UI
// instead of arriving pre-worded from the API.
export interface RiskProfileDiffWarning {
  code: string;
  args: any[];
}

export interface RiskProfileVersionDiff {
  templateId: string;
  sector: string;
  versionId: string;
  versionNumber: number;
  baseVersionId?: string;
  baseVersionNumber?: number;
  summary: Record<string, number>;
  added: RiskProfileDiffEntry[];
  edited: RiskProfileDiffEntry[];
  archived: RiskProfileDiffEntry[];
  warnings: RiskProfileDiffWarning[];
  isEmpty: boolean;
}

export interface RiskProfileReviewEntry {
  entryId: string;
  sector: string;
  templateId?: string;
  itemType: RiskProfileItemType;
  submittedText: string;
  submittedUnit?: string;
  submittedTarget?: string;
  submittedMeansOfVerification?: string[];
  submittedSesStandards?: string[];
  projectRefId: string;
  projectName?: string;
  reportType: string;
  reportVersion?: string;
  reportId?: string;
  pinnedVersionNumber?: number;
  linkedToType?: RiskProfileItemType;
  linkedToCodes?: string[];
  submittedBy: string;
  submittedTime: number;
  status: RiskProfileReviewStatus;
  resultingItemCode?: string;
  rejectReason?: string;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedTime?: number;
}

// What GET riskProfileTemplate/get returns: enough to draw the whole editor header.
export interface RiskProfileTemplateDetail {
  template: RiskProfileTemplateRow;
  versions: RiskProfileVersion[];
  viewingVersion: RiskProfileVersion | null;
  counts: {
    activities: number;
    risks: number;
    measures: number;
    indicators: number;
  };
}
