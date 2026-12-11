// The two controlled vocabularies of a risk profile indicator. They are kept in one file
// because they are only ever read together: an indicator carries one of each, and the
// add/edit dialog offers both side by side.

// Scoring shape of a risk profile indicator, set by the registry when the indicator is
// authored. Drives which fields of RiskProfileIndicator.criteria are REQUIRED, not which
// may be present: progressive must carry needsWork, pass_fail may carry it and needs
// only fail/pass.
export enum RiskIndicatorType {
  PASS_FAIL = "pass_fail",
  PROGRESSIVE = "progressive",
}

// What an indicator's target is measured in. PER-COUNTRY CUSTOMIZATION POINT: the values
// are stored on the row as written here, so adding one is safe and renaming one is not.
export enum RiskIndicatorUnit {
  PERCENTAGE = "%",
  COUNT = "#",
  YES_NO = "Yes/No",
  RATIO = "Ratio",
  TEXT = "Text",
}
