import { HttpException, HttpStatus } from "@nestjs/common";

// The keys a document payload carries its safeguards data under: the PDD's and the Validation
// Report's screening, and the Monitoring and Verification Reports' register.
export const SAFEGUARDS_PAYLOAD_KEYS = ["safeguardsScreening", "safeguards"] as const;

// Refuses a document that carries safeguards data while the Safeguards module is disabled.
//
// The toggle hides the safeguards steps in the UI, so the forms never send these keys when it is
// off. A direct API or MRV call still could, and without this check the data would be stored -
// a register projected, custom risks queued for review - unseen until the module is enabled,
// by which time nobody chose to enter it. Rejecting tells the caller at once; silently dropping
// the keys would lose their data without a trace.
//
// Absent (undefined or null) is not "carrying data": a document without safeguards is valid
// whichever way the toggle is set.
export const assertSafeguardsPayloadAllowed = (
  data: Record<string, unknown> | undefined | null,
  safeguardsEnabled: boolean
): void => {
  if (safeguardsEnabled) return;

  const sent = SAFEGUARDS_PAYLOAD_KEYS.filter(
    (key) => data?.[key] !== undefined && data?.[key] !== null
  );
  if (sent.length === 0) return;

  throw new HttpException(
    `Safeguards module is not enabled. Remove ${sent.join(", ")} from the document data.`,
    HttpStatus.BAD_REQUEST
  );
};
