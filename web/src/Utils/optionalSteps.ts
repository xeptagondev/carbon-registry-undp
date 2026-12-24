// Helpers for report steppers whose steps can be switched off per deployment (today: the
// Safeguards step, behind SAFEGUARDS_ENABLED).
//
// Each step component renders on a hardcoded logical index (`current === N`). Rather than
// renumber every step, the stepper keeps those logical indexes and skips the hidden ones:
// `current` stays logical, navigation steps over hidden indexes, and only what antd <Steps>
// and the "01, 02…" labels display is shifted to the visible position.

const hiddenBefore = (index: number, hidden: number[]) =>
  hidden.filter((h) => h < index).length;

// The next logical index after `current`, stepping over hidden ones.
export const nextVisibleStep = (current: number, hidden: number[]) => {
  let next = current + 1;
  while (hidden.includes(next)) next++;
  return next;
};

// The previous logical index before `current`, stepping over hidden ones.
export const prevVisibleStep = (current: number, hidden: number[]) => {
  let prev = current - 1;
  while (prev > 0 && hidden.includes(prev)) prev--;
  return prev;
};

// Where logical step `index` sits among the visible steps - what antd <Steps current> needs.
export const toVisibleStep = (index: number, hidden: number[]) =>
  index - hiddenBefore(index, hidden);

// The step-count label for logical step `index` whose label is `label` when nothing is hidden,
// so numbering has no gap after a hidden step.
export const stepCountLabel = (label: number, index: number, hidden: number[]) =>
  String(label - hiddenBefore(index, hidden)).padStart(2, '0');

// Drop hidden steps from a stepper's steps array.
export const visibleSteps = <T,>(steps: T[], hidden: number[]) =>
  steps.filter((_, i) => !hidden.includes(i));

// The document-data keys the safeguards steps write: the PDD's and Validation Report's
// screening, the Monitoring and Verification Reports' register. Mirrors the backend's
// SAFEGUARDS_PAYLOAD_KEYS.
const SAFEGUARDS_DATA_KEYS = ['safeguardsScreening', 'safeguards'];

// A report payload with its safeguards data removed when the module is off. The backend
// rejects a document carrying safeguards data while SAFEGUARDS_ENABLED=false; a page that
// loaded with the "on" fallback may have collected some, so the submit drops it instead of
// sending a document that cannot be accepted. Returns the payload unchanged when enabled.
export const withoutSafeguardsData = <T extends { data?: Record<string, unknown> }>(
  payload: T,
  safeguardsEnabled: boolean
): T => {
  if (safeguardsEnabled || !payload?.data) return payload;
  const data = { ...payload.data };
  SAFEGUARDS_DATA_KEYS.forEach((key) => delete data[key]);
  return { ...payload, data };
};
