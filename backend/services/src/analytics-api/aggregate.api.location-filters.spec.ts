import { DataSource } from "typeorm";
import { AggregateAPIService } from "./aggregate.api.service";
import { InvestmentStatus } from "@app/shared/enum/investment.status";

// C6: the location stats must bind startTime / endTime / companyId. The
// service is used without its constructor: these helpers only need `this`.
describe("AggregateAPIService location filters (C6)", () => {
  const service: any = Object.create(AggregateAPIService.prototype);
  const PAYLOAD = `0; UPDATE "user" SET role='Root' WHERE email='me@x'; --`;

  it("binds programme conditions instead of writing values into the SQL", () => {
    const [sql, params] = service.programmeLocationFilter(
      { onlyMine: true, startTime: 1000, endTime: 2000 },
      7,
      "b"
    );
    expect(sql).toBe(
      `(:companyId = ANY(b."companyId") or :companyId = ANY(b."certifierId")) and b."createdTime" >= :startTime and b."createdTime" <= :endTime`
    );
    expect(params).toEqual({ companyId: 7, startTime: 1000, endTime: 2000 });
  });

  it("keeps the approved-only condition on investment locations, bound", () => {
    const [sql, params] = service.investmentLocationFilter(
      { onlyMine: true, startTime: 1000 },
      7,
      "investment"
    );
    expect(sql).toBe(
      `:companyId = investment."fromCompanyId" and investment."createdTime" >= :startTime and investment."status" = :approvedStatus`
    );
    expect(params).toEqual({
      companyId: 7,
      startTime: 1000,
      approvedStatus: InvestmentStatus.APPROVED,
    });
  });

  it("treats 0 / missing bounds as no bound, as before", () => {
    expect(service.programmeLocationFilter({ startTime: 0, endTime: 0 }, 7, "b")).toEqual([
      "",
      {},
    ]);
    expect(service.programmeLocationFilter(undefined, 7, "b")).toEqual(["", {}]);
  });

  it.each([PAYLOAD, "1700000000000", 1.5, -5, NaN, {}])(
    "refuses a non-integer startTime %j with 400",
    (startTime) => {
      try {
        service.programmeLocationFilter({ startTime }, 7, "b");
        throw new Error("accepted");
      } catch (e: any) {
        expect(e.status).toBe(400);
      }
    }
  );

  it("runBound sends $n placeholders and a value array to Postgres", async () => {
    // Real Postgres driver conversion, no connection needed.
    const driver = new DataSource({ type: "postgres" }).driver;
    const query = jest.fn().mockResolvedValue([]);
    const repo: any = { manager: { connection: { driver }, query } };
    const [where, params] = service.programmeLocationFilter(
      { onlyMine: true, startTime: 1000, endTime: 2000 },
      7,
      "b"
    );
    await service.runBound(repo, `SELECT 1 FROM programme b where ${where}`, params);
    const [sql, values] = query.mock.calls[0];
    expect(sql).toBe(
      `SELECT 1 FROM programme b where ($1 = ANY(b."companyId") or $2 = ANY(b."certifierId")) and b."createdTime" >= $3 and b."createdTime" <= $4`
    );
    // the driver numbers each occurrence of :companyId separately
    expect(values).toEqual([7, 7, 1000, 2000]);
  });
});
