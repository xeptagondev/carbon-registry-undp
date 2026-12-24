import { HttpException, HttpStatus } from "@nestjs/common";
import { assertSafeguardsPayloadAllowed } from "./safeguards-payload.check";

describe("assertSafeguardsPayloadAllowed", () => {
  const rejected = (data: any) => {
    try {
      assertSafeguardsPayloadAllowed(data, false);
    } catch (error) {
      return error as HttpException;
    }
    return undefined;
  };

  it("allows anything while the module is enabled", () => {
    expect(() =>
      assertSafeguardsPayloadAllowed(
        { safeguardsScreening: { overallRiskCategory: "Low" }, safeguards: { risks: [] } },
        true
      )
    ).not.toThrow();
  });

  it("allows a document without safeguards data while disabled", () => {
    expect(() => assertSafeguardsPayloadAllowed({ basicInformation: {} }, false)).not.toThrow();
    expect(() => assertSafeguardsPayloadAllowed(undefined, false)).not.toThrow();
  });

  it("treats null and undefined keys as absent", () => {
    expect(() =>
      assertSafeguardsPayloadAllowed({ safeguardsScreening: null, safeguards: undefined }, false)
    ).not.toThrow();
  });

  it("rejects a PDD or Validation Report screening while disabled", () => {
    const error = rejected({ safeguardsScreening: { overallRiskCategory: "Low" } });
    expect(error).toBeInstanceOf(HttpException);
    expect(error?.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(error?.message).toContain("safeguardsScreening");
  });

  it("rejects a Monitoring or Verification register while disabled, even an empty one", () => {
    const error = rejected({ safeguards: {} });
    expect(error?.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(error?.message).toContain("safeguards");
  });

  it("names every safeguards key sent", () => {
    const error = rejected({ safeguardsScreening: {}, safeguards: {} });
    expect(error?.message).toContain("safeguardsScreening, safeguards");
  });
});
