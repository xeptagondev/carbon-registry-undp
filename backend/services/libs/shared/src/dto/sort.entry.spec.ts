import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { SortEntry } from "./sort.entry";
import { QueryDto } from "./query.dto";

const errorsFor = (sort: any) =>
  validateSync(plainToInstance(SortEntry, sort)).map((e) => e.property);

describe("SortEntry validation (C4)", () => {
  it.each([
    { key: "name", order: "ASC" },
    { key: "createdTime", order: "desc" },
    { key: "company.name", order: "DESC" },
    { key: "data->>x", order: "ASC", nullFirst: true },
  ])("accepts %j", (sort) => {
    expect(errorsFor(sort)).toEqual([]);
  });

  it("rejects the report's time-based blind payload", () => {
    expect(
      errorsFor({
        key: `name", (CASE WHEN (SELECT substr(password,1,1) FROM "user" LIMIT 1)='a' THEN pg_sleep(3) ELSE 0 END) --`,
        order: "ASC",
      })
    ).toContain("key");
  });

  it.each([`name"`, "a b", "a;b", "a.b.c", "", 5])("rejects key %j", (key) => {
    expect(errorsFor({ key, order: "ASC" })).toContain("key");
  });

  it.each(["ASC; DROP TABLE x", "ascend", "", "RANDOM()"])(
    "rejects order %j",
    (order) => {
      expect(errorsFor({ key: "name", order })).toContain("order");
    }
  );

  it("rejects a non-boolean nullFirst", () => {
    expect(errorsFor({ key: "name", order: "ASC", nullFirst: "yes" })).toContain(
      "nullFirst"
    );
  });

  it("is enforced when nested in a QueryDto body", () => {
    const errors = validateSync(
      plainToInstance(QueryDto, {
        page: 1,
        size: 10,
        sort: { key: `x" --`, order: "ASC" },
      })
    );
    expect(errors.map((e) => e.property)).toContain("sort");
  });
});
