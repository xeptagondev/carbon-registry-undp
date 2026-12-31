import { HttpException } from "@nestjs/common";
import { HelperService } from "./helpers.service";

// Minimal stand-in for TypeORM EntityMetadata: only .columns is read.
const col = (name: string, type: any = "varchar", isSelect = true) => ({
  propertyName: name,
  databaseName: name,
  type,
  isSelect,
});
const entity = (...columns: any[]) => ({ columns } as any);

const testEntity = entity(
  col("status"),
  col("age", "int"),
  col("programmeTitle"),
  col("companyId", "int"),
  col("independentCertifiers", "int"),
  col("certifierId", "int"),
  col("data", "jsonb"),
  col("a"),
  col("b"),
  col("x"),
  col("name"),
  col("password", "varchar", false), // select: false, like User.password
  col("apiKey", "varchar", false),   // select: false, like User.apiKey
  col("token")                       // selectable but on the sensitive list
);

describe("HelperService.generateWhereClause", () => {
  const helper = new HelperService({} as any, {} as any);
  const where = (filterAnd: any[], filterOr?: any[], columns: any = testEntity) =>
    helper.generateWhereClause({ filterAnd, filterOr } as any, undefined, columns);

  describe("values are bound as parameters, never written into the SQL", () => {
    it("binds equality, comparison and like values", () => {
      expect(
        where([
          { key: "status", operation: "=", value: "active" },
          { key: "age", operation: ">=", value: 20 },
          { key: "programmeTitle", operation: "like", value: "%sol%" },
        ])
      ).toEqual([
        `"status" = :flt_0 and "age" >= :flt_1 and LOWER("programmeTitle") like LOWER(:flt_2)`,
        { flt_0: "active", flt_1: 20, flt_2: "%sol%" },
      ]);
    });

    it("binds IN / ANY / @> / ->> / keyOperation values", () => {
      expect(where([{ key: "companyId", operation: "IN", value: [1, 2] }])).toEqual([
        `"companyId" in (:...flt_0)`,
        { flt_0: [1, 2] },
      ]);
      expect(where([{ key: "companyId", operation: "ANY", value: 4 }])).toEqual([
        `:flt_0 = ANY("companyId")`,
        { flt_0: 4 },
      ]);
      expect(
        where([{ key: "independentCertifiers", operation: "@>", value: "{4}" }])
      ).toEqual([`"independentCertifiers" @> :flt_0`, { flt_0: "{4}" }]);
      expect(where([{ key: "data->>x", operation: "=", value: "a" }])).toEqual([
        `"data"->>'x' = :flt_0`,
        { flt_0: "a" },
      ]);
      expect(
        where([
          { key: "certifierId", operation: ">", value: 0, keyOperation: "cardinality" },
        ])
      ).toEqual([`CARDINALITY("certifierId") > :flt_0`, { flt_0: 0 }]);
    });

    it("numbers parameters across filterAnd, filterOr and nested filters", () => {
      expect(
        where(
          [
            { key: "a", operation: "=", value: 1 },
            {
              key: "x",
              operation: "=",
              value: { filterOr: [{ key: "b", operation: "=", value: 2 }] },
            },
          ],
          [{ key: "b", operation: "=", value: 3 }]
        )
      ).toEqual([
        `("a" = :flt_0 and ("b" = :flt_1)) and ("b" = :flt_2)`,
        { flt_0: 1, flt_1: 2, flt_2: 3 },
      ]);
    });

    it("keeps the literal NULL meaning SQL NULL", () => {
      expect(where([{ key: "a", operation: "=", value: "NULL" }])).toEqual([
        `"a" = NULL`,
        {},
      ]);
    });

    it("gives the same SQL text for the same filter (stats cache relies on it)", () => {
      const f = [{ key: "status", operation: "=", value: "x" }];
      expect(where(f)[0]).toBe(where([{ ...f[0], value: "y" }])[0]);
    });

    it("appends the ability condition and returns it alone when there are no filters", () => {
      expect(
        helper.generateWhereClause(
          { filterAnd: [{ key: "a", operation: "=", value: 1 }] } as any,
          `"companyId" = 5`,
          testEntity
        )
      ).toEqual([`("a" = :flt_0) and ("companyId" = 5)`, { flt_0: 1 }]);
      expect(helper.generateWhereClause({} as any, "x = 1", undefined)).toEqual([
        "x = 1",
        {},
      ]);
    });
  });

  describe("column allowlist from entity metadata", () => {
    it("rejects keys that are not columns of the queried entity", () => {
      expect(() => where([{ key: "notAColumn", operation: "=", value: 1 }])).toThrow(
        HttpException
      );
    });

    it.each(["password", "apiKey", "token"])(
      "rejects sensitive column %j (would leak it via LIKE 'a%%')",
      (key) => {
        expect(() => where([{ key, operation: "like", value: "a%" }])).toThrow(
          HttpException
        );
      }
    );

    it("only allows ->> on json/jsonb columns", () => {
      expect(() => where([{ key: "name->>x", operation: "=", value: "a" }])).toThrow(
        HttpException
      );
    });

    it("accepts columns of any entity passed for a joined query", () => {
      const joined = entity(col("title"));
      expect(
        where([{ key: "title", operation: "=", value: "t" }], undefined, [
          testEntity,
          joined,
        ])
      ).toEqual([`LOWER("title") = LOWER(:flt_0)`, { flt_0: "t" }]);
      expect(() => where([{ key: "title", operation: "=", value: "t" }])).toThrow(
        HttpException
      );
    });

    it("applies the allowlist inside nested filters", () => {
      expect(() =>
        where([
          {
            key: "x",
            operation: "=",
            value: { filterAnd: [{ key: "password", operation: "=", value: 1 }] },
          },
        ])
      ).toThrow(HttpException);
    });

    it("fails loudly when a caller forgets the metadata", () => {
      expect(() =>
        helper.generateWhereClause(
          { filterAnd: [{ key: "status", operation: "=", value: "a" }] } as any,
          undefined,
          undefined
        )
      ).toThrow("generateWhereClause called without column metadata");
    });
  });

  describe("injection attempts are rejected or neutralised", () => {
    it("rejects the operation payload from the report", () => {
      expect(() =>
        where([
          {
            key: "alpha2",
            operation: `= 'x' UNION SELECT email, password FROM "user" --`,
            value: "a",
          },
        ])
      ).toThrow(HttpException);
    });

    it.each([
      `name" OR 1=1 --`,
      `companyId; DROP TABLE x`,
      `a->>b'); --`,
      ``,
      `a b`,
    ])("rejects key %j", (key) => {
      expect(() => where([{ key, operation: "=", value: 1 }])).toThrow(HttpException);
    });

    it("rejects non-string keys and operations", () => {
      expect(() => where([{ key: { a: 1 }, operation: "=", value: 1 }])).toThrow(
        HttpException
      );
      expect(() => where([{ key: "a", operation: undefined, value: 1 }])).toThrow(
        HttpException
      );
    });

    it("rejects keyOperation outside the allowlist", () => {
      expect(() =>
        where([
          { key: "a", operation: "=", value: 1, keyOperation: "pg_sleep(5);--" },
        ])
      ).toThrow(HttpException);
    });

    it("keeps quote-breaking values out of the SQL text entirely", () => {
      const payload = "x' OR '1'='1";
      const [sql, params] = where([{ key: "a", operation: "=", value: payload }]);
      expect(sql).toBe(`"a" = :flt_0`);
      expect(sql).not.toContain("OR");
      expect(params).toEqual({ flt_0: payload });

      const [inSql, inParams] = where([
        { key: "a", operation: "in", value: ["x'), (select 1"] },
      ]);
      expect(inSql).toBe(`"a" in (:...flt_0)`);
      expect(inParams).toEqual({ flt_0: ["x'), (select 1"] });
    });

    it("rejects object values, empty or non-array IN values, NaN and undefined", () => {
      for (const value of [{ x: 1 }, NaN, undefined]) {
        expect(() => where([{ key: "a", operation: "=", value }])).toThrow(
          HttpException
        );
      }
      expect(() => where([{ key: "a", operation: "in", value: "1) --" }])).toThrow(
        HttpException
      );
      expect(() => where([{ key: "a", operation: "in", value: [] }])).toThrow(
        HttpException
      );
      expect(() => where([{ key: "a", operation: "in", value: [[1]] }])).toThrow(
        HttpException
      );
    });

    it("validates filterOr and nested filters too", () => {
      expect(() =>
        where([], [{ key: "a", operation: "= 1 OR 1=1 --", value: 1 }])
      ).toThrow(HttpException);
      expect(() =>
        where([
          {
            key: "x",
            operation: "=",
            value: { filterAnd: [{ key: 'a"', operation: "=", value: 1 }] },
          },
        ])
      ).toThrow(HttpException);
    });
  });
});

describe("HelperService sort keys (C4)", () => {
  const helper = new HelperService({} as any, {} as any);

  it("builds ORDER BY identifiers for plain, ->> and [n] keys", () => {
    expect(helper.generateSortCol("programmeTitle")).toBe(`"programmeTitle"`);
    expect(helper.generateSortCol("data->>x")).toBe(`"data"->>'x'`);
    expect(helper.generateSortCol("companyId[1]")).toBe(`"companyId"[1]`);
  });

  it.each([
    // the report's time-based blind payload
    `name", (CASE WHEN (SELECT substr(password,1,1) FROM "user" LIMIT 1)='a' THEN pg_sleep(3) ELSE 0 END) --`,
    `name"`,
    `companyId[1]; DROP TABLE x`,
    `companyId[1 OR 1=1]`,
    `company.name`,
    ``,
  ])("generateSortCol rejects %j", (key) => {
    expect(() => helper.generateSortCol(key)).toThrow(HttpException);
  });

  it("generateSortCol rejects non-strings", () => {
    expect(() => helper.generateSortCol(undefined)).toThrow(HttpException);
    expect(() => helper.generateSortCol({} as any)).toThrow(HttpException);
  });

  it("assertColumnAllowed accepts real columns and refuses hidden or unknown ones", () => {
    expect(() => helper.assertColumnAllowed("name", testEntity)).not.toThrow();
    for (const key of ["password", "apiKey", "token", "notAColumn", 'name"']) {
      expect(() => helper.assertColumnAllowed(key, testEntity)).toThrow(
        HttpException
      );
    }
  });
});

describe("HelperService.assertSortKey (per-endpoint sort allowlist)", () => {
  const helper = new HelperService({} as any, {} as any);

  it("allows no sort at all", () => {
    for (const sort of [undefined, null, {}, { key: "" }]) {
      expect(() => helper.assertSortKey(sort as any, testEntity)).not.toThrow();
    }
  });

  it("allows real columns of the queried entity", () => {
    expect(() => helper.assertSortKey({ key: "name" }, testEntity)).not.toThrow();
    expect(() => helper.assertSortKey({ key: "data->>x" }, testEntity)).not.toThrow();
  });

  it("allows the endpoint's own computed keys", () => {
    expect(() =>
      helper.assertSortKey({ key: "totalCredits" }, testEntity, ["totalCredits"])
    ).not.toThrow();
  });

  it.each(["notAColumn", "password", "apiKey", "token", "company.name", 'name"'])(
    "rejects %j",
    (key) => {
      expect(() => helper.assertSortKey({ key }, testEntity)).toThrow(HttpException);
    }
  );

  it("checks joined entities when several are passed", () => {
    const joined = entity(col("title"));
    expect(() =>
      helper.assertSortKey({ key: "title" }, [testEntity, joined])
    ).not.toThrow();
    expect(() => helper.assertSortKey({ key: "title" }, testEntity)).toThrow(
      HttpException
    );
  });
});
