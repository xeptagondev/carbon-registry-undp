import { CertifierScrapeService } from "./certifier-scrape.service";

// Values scraped from the external certifier list must reach SQL as bound
// parameters. A quote in the scraped initials used to break out of the
// concatenated LIKE '%...%' string.
describe("CertifierScrapeService bound queries", () => {
  it("binds scraped initials in both email lookups", async () => {
    const initials = `X' OR '1'='1`;
    const query = jest
      .fn()
      // first lookup finds a match, so the second one runs too
      .mockResolvedValueOnce([{ email: "nce.digital+X@undp.org" }])
      .mockResolvedValueOnce([]);
    const service: any = Object.create(CertifierScrapeService.prototype);
    service.logger = { log: jest.fn(), error: jest.fn(), verbose: jest.fn() };
    service.scrape = jest.fn().mockResolvedValue({
      activeRowsfinal: [{ initials, number: "1", entity: "E1" }],
      deactiveRowsfinal: [],
    });
    service.companyService = {
      findByTaxId: jest.fn().mockResolvedValue(null),
      // stop start() after the two lookups
      create: jest.fn().mockRejectedValue(new Error("stop")),
    };
    service.userService = {
      create: jest.fn().mockRejectedValue(new Error("stop")),
    };
    service.companyRepo = { query };

    await service.start().catch(() => undefined);

    expect(query).toHaveBeenCalledTimes(2);
    const [[sql1, params1], [sql2, params2]] = query.mock.calls;
    expect(sql1).toBe('SELECT "email" FROM "company" WHERE "email" LIKE $1');
    expect(params1).toEqual([`%nce.digital+${initials}@undp.org%`]);
    expect(sql2).toBe(
      'SELECT "email" FROM "company" WHERE "email" LIKE $1 ORDER BY "email" DESC LIMIT 1'
    );
    expect(params2).toEqual([`%${initials}%`]);
    for (const sql of [sql1, sql2]) expect(sql).not.toContain("OR '1'='1");
  });
});
