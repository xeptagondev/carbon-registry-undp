import { NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SafeguardsEnabledGuard } from "./safeguards-enabled.guard";

describe("SafeguardsEnabledGuard", () => {
  const guardWith = (safeguardsEnabled: boolean | undefined) =>
    new SafeguardsEnabledGuard(
      new ConfigService(
        safeguardsEnabled === undefined ? {} : { features: { safeguardsEnabled } }
      )
    );

  it("allows the request when the module is enabled", () => {
    expect(guardWith(true).canActivate()).toBe(true);
  });

  it("throws 404 when the module is disabled", () => {
    expect(() => guardWith(false).canActivate()).toThrow(NotFoundException);
  });

  it("allows the request when the setting is absent", () => {
    expect(guardWith(undefined).canActivate()).toBe(true);
  });
});
