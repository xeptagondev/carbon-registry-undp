import { toCsvCell } from "./csv-cell";
import { toCsv } from "../../../aef-v2/src/export/csv";

// F6: exported values must not run as spreadsheet formulas or break the columns.
describe("F6 CSV cell escaping", () => {
  it.each(["=1+1", "+1+1", "-1+cmd|' /C calc'!A0", "@SUM(A1)", "\t=1", "\r=1"])(
    "prefixes the formula %j with a quote",
    (v) => expect(toCsvCell(v)).toBe(`"'${v}"`)
  );

  it.each(["-500", "+3", "-1.25", "1e5", 42, -7])("leaves the number %j alone", (v) => {
    expect(toCsvCell(v)).toBe(`"${v}"`);
  });

  it("doubles embedded quotes and keeps commas inside the cell", () => {
    expect(toCsvCell('The "Alpine" AG, Zurich')).toBe('"The ""Alpine"" AG, Zurich"');
  });

  it("writes empty for null and undefined", () => {
    expect(toCsvCell(null)).toBe('""');
    expect(toCsvCell(undefined)).toBe('""');
  });

  it("aef-v2 toCsv neutralises a formula and leaves plain text alone", () => {
    const row = (name: string) =>
      toCsv("t5AuthorizedEntities", [{ aefT5AuthorizedEntitiesName: name }], { bom: false });
    expect(row("=1+1")).toContain("'=1+1");
    expect(row("Alpine AG")).toContain("Alpine AG");
    expect(row("Alpine AG")).not.toContain("'Alpine AG");
  });
});
