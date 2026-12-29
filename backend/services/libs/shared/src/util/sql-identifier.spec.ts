import {
  COLUMN_KEY_PATTERN,
  SORT_COL_PATTERN,
  SORT_KEY_PATTERN,
} from "./sql-identifier";

// The literals these patterns replaced (helpers.service.ts KEY_PATTERN /
// SORT_COL_PATTERN and sort.entry.ts SORT_KEY_PATTERN). Moving them into one
// module must not change what they accept.
const ORIGINAL = {
  COLUMN_KEY_PATTERN: /^[A-Za-z0-9_]+(->>[A-Za-z0-9_]+)?$/,
  SORT_KEY_PATTERN: /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)?(->>[A-Za-z0-9_]+)?$/,
  SORT_COL_PATTERN: /^[A-Za-z0-9_]+(->>[A-Za-z0-9_]+|\[[0-9]+\])?$/,
};
const CURRENT = { COLUMN_KEY_PATTERN, SORT_KEY_PATTERN, SORT_COL_PATTERN };

const SAMPLES = [
  // valid shapes
  "name", "companyId", "created_time", "data->>country", "company.name",
  "companyId[1]", "company.name->>x",
  // invalid / malicious
  "", " ", "a b", 'name"', "name'", "a;b", "a.b.c", "a->>", "->>a", "a->>b->>c",
  "a[1", "a[x]", "a[1]->>b", "a.b[1]", "company..name",
  `name", (CASE WHEN (SELECT substr(password,1,1) FROM "user" LIMIT 1)='a' THEN pg_sleep(3) ELSE 0 END) --`,
  "x' OR '1'='1", "a\nb", "a\u0000b",
];

describe("sql-identifier patterns", () => {
  for (const name of Object.keys(ORIGINAL) as (keyof typeof ORIGINAL)[]) {
    it(`${name} accepts exactly what the original literal accepted`, () => {
      for (const s of SAMPLES) {
        expect([s, CURRENT[name].test(s)]).toEqual([s, ORIGINAL[name].test(s)]);
      }
    });
  }

  it("documents the differences between the three shapes", () => {
    expect(COLUMN_KEY_PATTERN.test("company.name")).toBe(false);
    expect(SORT_KEY_PATTERN.test("company.name")).toBe(true);
    expect(SORT_COL_PATTERN.test("company.name")).toBe(false);
    expect(SORT_COL_PATTERN.test("companyId[1]")).toBe(true);
    expect(COLUMN_KEY_PATTERN.test("companyId[1]")).toBe(false);
  });
});
