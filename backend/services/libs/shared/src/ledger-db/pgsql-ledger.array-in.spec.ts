import { PgSqlLedgerService } from "./pgsql-ledger.service";
import { ArrayIn } from "./ledger.db.interface";

// ArrayIn (e.g. "programmes where companyId contains X") used to write its
// value into the ledger SQL: data @> '{"companyId": [<value>]}'. It must now be
// a bound jsonb parameter, in step with the other parameters.
describe("PgSqlLedgerService ArrayIn binding", () => {
  let service: any;
  let calls: [string, any[]][];

  beforeEach(() => {
    calls = [];
    const client = {
      query: jest.fn(async (sql: string, params?: any[]) => {
        calls.push([sql, params]);
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    service = Object.create(PgSqlLedgerService.prototype);
    service.tableName = "programmes";
    service.projectTable = "projects";
    service.creditBlocksTable = "credit_blocks";
    service.dbCon = { connect: jest.fn().mockResolvedValue(client) };
    service.logger = { log: jest.fn(), error: jest.fn(), debug: jest.fn(), verbose: jest.fn(), warn: jest.fn() };
  });

  const selects = () =>
    calls.filter(([sql]) => /^select/i.test(sql.trim()) && !sql.includes("pg_advisory"));

  it("binds the containment document as a jsonb parameter", async () => {
    await service.getAndUpdateTx(
      { programmes: { currentStage: "Authorised", companyId: new ArrayIn("companyId", 5) } },
      () => [{}, {}, {}]
    );
    const [sql, params] = selects()[0];
    expect(sql).toContain(`data->>'currentStage' = $1 and data @> $2::jsonb`);
    expect(params).toEqual(["Authorised", JSON.stringify({ companyId: [5] })]);
  });

  it("keeps a numeric-string id matching the stored numbers, as before", async () => {
    await service.getAndUpdateTx(
      { programmes: { certifierId: new ArrayIn("certifierId", "7") } },
      () => [{}, {}, {}]
    );
    expect(selects()[0][1]).toEqual([JSON.stringify({ certifierId: [7] })]);
  });

  it.each([`5]}' OR '1'='1`, "5; DROP TABLE programmes", "", null, 1.5, true])(
    "refuses a non-integer ArrayIn value %j before any query runs",
    async (value) => {
      await expect(
        service.getAndUpdateTx(
          { programmes: { companyId: new ArrayIn("companyId", value) } },
          () => [{}, {}, {}]
        )
      ).rejects.toThrow("must be an integer id");
      expect(selects()).toHaveLength(0);
    }
  );
});
