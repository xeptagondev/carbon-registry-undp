/**
 * Lifecycle of one local record's sync into CAD Trust.
 *
 * String-valued on purpose. `AsyncActionType` is a numeric enum whose Postgres
 * labels are ordinals, which makes every addition a migration and every reorder
 * a data corruption. These enums avoid that entirely.
 */
export enum CadTrustSyncStatus {
  /** A row exists but nothing has been sent yet. */
  PENDING = "PENDING",
  /** Written to the CADT node's private staging table. Not yet public. */
  STAGED = "STAGED",
  /** Published to the network by a staging commit. */
  COMMITTED = "COMMITTED",
  /** Staging failed; see lastError. Not on the node, so safe to re-drive. */
  FAILED = "FAILED",
  /**
   * Staged, but the commit failed; see lastError. Still on the node, so it must
   * never be re-staged (that would publish a duplicate): the next successful
   * commit publishes it and flips it to COMMITTED.
   */
  COMMIT_FAILED = "COMMIT_FAILED",
}

/** Statuses whose record sits in the node's staging table, waiting for a commit. */
export const CADTRUST_STAGED_STATUSES: CadTrustSyncStatus[] = [
  CadTrustSyncStatus.STAGED,
  CadTrustSyncStatus.COMMIT_FAILED,
];

/** True when the record is on the node and only a commit is owed. */
export const isStagedOnNode = (status?: CadTrustSyncStatus): boolean =>
  CADTRUST_STAGED_STATUSES.includes(status);
