import { seedFromCsvIfEnabled } from "./seed-csv";

// C1: the start-up CSV seed is opt-in, ordered, and never logs the files.
describe("seedFromCsvIfEnabled (C1)", () => {
  const ORGS = "NAME,EMAIL,PHONE,TAX ID,TYPE\nOrg A,a@x.com,,111,PD\n";
  const USERS =
    "NAME,EMAIL,PHONE,ORG,TYPE,ROLE,PASSWORD\nTest User,u@x.com,,Gov,DNA,admin,s3cret-123\n\n";
  let run: jest.Mock;
  let log: jest.Mock;
  const files: Record<string, string> = { "organisations.csv": ORGS, "users.csv": USERS };
  const deps = (present = files) => ({
    exists: (p: string) => p in present,
    read: (p: string) => present[p],
    run,
    log,
  });

  beforeEach(() => {
    run = jest.fn().mockResolvedValue(undefined);
    log = jest.fn();
  });

  it.each([undefined, "false", "1", "TRUE"])(
    "imports nothing when SEED_USERS_CSV is %j",
    async (flag) => {
      await seedFromCsvIfEnabled({ SEED_USERS_CSV: flag }, deps());
      expect(run).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(expect.stringContaining("skipping CSV seed"));
    }
  );

  it("stays silent when there are no files", async () => {
    await seedFromCsvIfEnabled({ SEED_USERS_CSV: "true" }, deps({}));
    expect(run).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("imports organisations before users when enabled", async () => {
    await seedFromCsvIfEnabled({ SEED_USERS_CSV: "true" }, deps());
    expect(run.mock.calls.map(([e]) => e.type)).toEqual(["IMPORT_ORG", "IMPORT_USERS"]);
    expect(run.mock.calls[1][0].body).toBe(USERS);
  });

  it("never logs file contents, only counts", async () => {
    await seedFromCsvIfEnabled({ SEED_USERS_CSV: "true" }, deps());
    const logged = log.mock.calls.map(([m]) => m).join("\n");
    expect(logged).not.toContain("s3cret-123");
    expect(logged).not.toContain("u@x.com");
    expect(logged).toContain("Seeding up to 1 users from users.csv (insert-only)");
    expect(logged).toContain("Seeding up to 1 organisations from organisations.csv");
  });
});
