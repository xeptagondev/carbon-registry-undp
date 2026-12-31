import { PgSqlLedgerService } from "./pgsql-ledger.service";

// H7: getAndUpdateTx used to read, re-read and write in three separate
// transactions, so two concurrent transfers could both spend one balance.
// It must now be one transaction that first locks every table it reads.
describe("PgSqlLedgerService getAndUpdateTx single transaction", () => {
  let service: any;
  let client: any;
  let sqls: string[];
  let lockParams: any[];

  beforeEach(() => {
    sqls = [];
    lockParams = [];
    client = {
      query: jest.fn(async (sql: string, params?: any[]) => {
        sqls.push(sql.trim());
        if (sql.includes("pg_advisory_xact_lock")) lockParams.push(params?.[0]);
        if (/^select \* from/i.test(sql.trim())) {
          return { rows: [{ data: { creditBlockId: "B1", creditAmount: 100 } }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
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

  const kind = (sql: string) =>
    sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK"
      ? sql
      : sql.includes("pg_advisory_xact_lock")
      ? "LOCK"
      : /^insert/i.test(sql)
      ? "INSERT"
      : "SELECT";

  it("reads, re-reads and writes inside one BEGIN/COMMIT, after the locks", async () => {
    await service.getAndUpdateTx(
      { credit_blocks: { creditBlockId: "B1" }, projects: { refId: "P1" } },
      () => [
        { credit_blocks: { creditAmount: 40 } },
        { credit_blocks: { creditBlockId: "B1" } },
        { "credit_blocks#new": { creditBlockId: "B2", creditAmount: 60 } },
      ]
    );

    expect(sqls.map(kind)).toEqual([
      "BEGIN",
      "LOCK",
      "LOCK",
      "SELECT",
      "SELECT",
      "SELECT",
      "INSERT",
      "INSERT",
      "COMMIT",
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("locks each table once, in sorted order, including history reads", async () => {
    await service.getAndUpdateTx(
      { projects: { refId: "P1" }, "history(programmes)": { "data.programmeId": "X" }, programmes: { programmeId: "X" } },
      () => [{}, {}, {}]
    );
    expect(lockParams).toEqual(["ledger:programmes", "ledger:projects"]);
  });

  it("rolls back and writes nothing when processing fails", async () => {
    await expect(
      service.getAndUpdateTx({ credit_blocks: { creditBlockId: "B1" } }, () => {
        throw new Error("insufficient balance");
      })
    ).rejects.toThrow("insufficient balance");

    const kinds = sqls.map(kind);
    expect(kinds).toContain("ROLLBACK");
    expect(kinds).not.toContain("COMMIT");
    expect(kinds).not.toContain("INSERT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back when a write fails", async () => {
    client.query.mockImplementation(async (sql: string) => {
      sqls.push(sql.trim());
      if (/^insert/i.test(sql.trim())) throw new Error("db down");
      return { rows: [], rowCount: 0 };
    });
    await expect(
      service.getAndUpdateTx({ credit_blocks: { creditBlockId: "B1" } }, () => [{}, {}, { credit_blocks: { creditBlockId: "B1" } }])
    ).rejects.toThrow("db down");
    expect(sqls.map(kind)).toContain("ROLLBACK");
    expect(sqls.map(kind)).not.toContain("COMMIT");
  });
});
