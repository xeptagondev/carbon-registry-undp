/**
 * Allowed shapes for client filter and sort keys. They become SQL identifiers,
 * which cannot be bound, so quotes, spaces and the like never match. Whether
 * the column exists is checked separately against entity metadata.
 */

/** One identifier: `name`, `companyId`, `created_time`. */
const IDENT = "[A-Za-z0-9_]+";

/** JSON field access on a json/jsonb column: `data->>country`. */
const JSON_PATH = `->>${IDENT}`;

/** Filter keys: `column` or `column->>path`. */
export const COLUMN_KEY_PATTERN = new RegExp(`^${IDENT}(${JSON_PATH})?$`);

/** Request sort keys (SortEntry): also `table.column`, e.g. `company.name`. */
export const SORT_KEY_PATTERN = new RegExp(
  `^${IDENT}(\\.${IDENT})?(${JSON_PATH})?$`
);

/** generateSortCol keys: also an array index (`companyId[1]`), never dotted. */
export const SORT_COL_PATTERN = new RegExp(
  `^${IDENT}(${JSON_PATH}|\\[[0-9]+\\])?$`
);
