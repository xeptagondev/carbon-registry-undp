import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { StatList } from "./stat.list.dto";
import { StatType } from "../enum/stat.type.enum";

// C6: statFilter must be validated when it arrives nested in a StatList body.
// Returns the dotted paths of every failing property.
const paths = (errors: any[], prefix = ""): string[] =>
  errors.flatMap((e) => {
    const path = prefix ? `${prefix}.${e.property}` : e.property;
    return e.children?.length ? paths(e.children, path) : [path];
  });
const errorsFor = (statFilter: any) =>
  paths(
    validateSync(
      plainToInstance(StatList, {
        stats: [{ type: Object.values(StatType)[0], statFilter }],
        category: "x",
        system: "x",
      })
    )
  ).join(" ");

describe("StatFilter validation (C6)", () => {
  it("rejects the report's stacked-statement payload in startTime", () => {
    expect(
      errorsFor({ startTime: `0; UPDATE "user" SET role='Root' WHERE email='me@x'; --` })
    ).toContain("startTime");
  });

  it.each([
    [{ endTime: "1700000000000" }, "endTime"],
    [{ startTime: 1.5 }, "startTime"],
    [{ startTime: -1 }, "startTime"],
    [{ onlyMine: "yes" }, "onlyMine"],
    [{ timeGroup: 1 }, "timeGroup"],
  ])("rejects %j", (statFilter, field) => {
    expect(errorsFor(statFilter)).toContain(field);
  });

  it("accepts what the dashboard sends (epoch ms, 0, booleans)", () => {
    for (const statFilter of [
      { startTime: 1719792000000, endTime: 1735689599999 },
      { startTime: 0, endTime: 0, onlyMine: true, timeGroup: false },
      undefined,
    ]) {
      expect(errorsFor(statFilter)).not.toContain("statFilter");
    }
  });
});
