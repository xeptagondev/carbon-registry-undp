import { PasswordHashService } from "./passwordHash.service";

// H1: with ENCODE_PASSWORD=true nobody could log in. Login hashed the typed
// password again and compared it with === to the stored hash, but bcrypt
// salts every hash randomly, so the two never matched. SALT_ROUNDS from the
// environment is a string, which bcrypt reads as a salt.
const build = (encodePassword: any, saltRounds: any = "4") =>
  new PasswordHashService({
    get: (key: string) =>
      key === "jwt.encodePassword" ? encodePassword : key === "jwt.saltRounds" ? saltRounds : undefined,
  } as any);

describe("PasswordHashService", () => {
  describe("with ENCODE_PASSWORD=true", () => {
    const service = build("true");

    it("stores a bcrypt hash, salted differently each time", () => {
      const a = service.getPasswordHash("123");
      const b = service.getPasswordHash("123");
      expect(a).toMatch(/^\$2[aby]\$04\$/);
      expect(a).not.toBe(b);
    });

    it("verifies the right password against its hash, and rejects a wrong one", async () => {
      const stored = service.getPasswordHash("s3cret!");
      expect(await service.verify("s3cret!", stored)).toBe(true);
      expect(await service.verify("wrong", stored)).toBe(false);
    });

    it("never accepts a stored value that is not a bcrypt hash", async () => {
      expect(await service.verify("123", "123")).toBe(false);
    });

    it("rejects a missing password or stored value", async () => {
      const stored = service.getPasswordHash("123");
      expect(await service.verify("", stored)).toBe(false);
      expect(await service.verify("123", undefined)).toBe(false);
      expect(await service.verify("123", null)).toBe(false);
    });

    it("reads SALT_ROUNDS from the environment (a string) as a number", () => {
      expect(build("true", "5").getPasswordHash("x")).toMatch(/^\$2[aby]\$05\$/);
    });

    it("falls back to 10 rounds when SALT_ROUNDS is not a usable number", () => {
      expect(build("true", "abc").getPasswordHash("x")).toMatch(/^\$2[aby]\$10\$/);
    });
  });

  describe("with ENCODE_PASSWORD unset or false (unchanged behaviour)", () => {
    it.each([false, "false", undefined])("stores and compares the password as given (%s)", async (flag) => {
      const service = build(flag);
      expect(service.getPasswordHash("123")).toBe("123");
      expect(await service.verify("123", "123")).toBe(true);
      expect(await service.verify("124", "123")).toBe(false);
    });
  });
});
