// Did a safeguards screening actually reach this project's PDD?
//
// Three reports ask this of the same object - the Validation Report's screening step, and the
// Monitoring Report's sector/category header - and the answer decides the same thing each time:
// whether the overall risk category is a read-only carry-over from the PDD or the user's to
// choose. It lives here rather than inside any one report because two definitions that drifted
// would make a project's category read-only on one step and editable on the next.
//
// Deliberately not "is the screening object present": a PDD filed before the screening step
// existed carries an empty one, and treating that as screened would leave the user a read-only
// empty field they could never complete. Presence of real content is the question.
export const hasSafeguardsScreening = (safeguardsScreening: any): boolean => {
  if (!safeguardsScreening) return false;

  const summary = safeguardsScreening?.screeningSummary;
  const document = safeguardsScreening?.screeningDocument;

  return (
    (typeof summary === 'string' && summary.trim() !== '') ||
    (Array.isArray(document) && document.length > 0)
  );
};
