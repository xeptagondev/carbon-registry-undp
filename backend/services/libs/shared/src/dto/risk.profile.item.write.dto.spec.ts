import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

import {
  RiskProfileIndicatorCreateDto,
  RiskProfileIndicatorUpdateDto,
} from "./risk.profile.item.write.dto";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";

// MatchesIndicatorType is the one hand-written validator on this file - the two built-in
// decorators around it (ValidateNested, IsEnum) are trusted to work. What is worth
// covering here is its cross-field logic: needsWork tied to type, not whether
// class-validator itself functions.
describe("RiskProfileIndicatorCreateDto - criteria/type cross-validation", () => {
  const base = {
    templateId: "11111111-1111-1111-1111-111111111111",
    description: "x",
    unit: RiskIndicatorUnit.PERCENTAGE,
  };

  async function errorsFor(payload: Record<string, unknown>) {
    const instance = plainToInstance(RiskProfileIndicatorCreateDto, payload);
    return validate(instance);
  }

  it("accepts a progressive indicator with needsWork", async () => {
    const errors = await errorsFor({
      ...base,
      type: RiskIndicatorType.PROGRESSIVE,
      criteria: { fail: "Not met", needsWork: "Partially met", pass: "Fully met" },
    });
    expect(errors.filter((e) => e.property === "criteria")).toEqual([]);
  });

  it("rejects a progressive indicator missing needsWork", async () => {
    const errors = await errorsFor({
      ...base,
      type: RiskIndicatorType.PROGRESSIVE,
      criteria: { fail: "Not met", pass: "Fully met" },
    });
    expect(errors.some((e) => e.property === "criteria")).toBe(true);
  });

  it("accepts a pass_fail indicator without needsWork", async () => {
    const errors = await errorsFor({
      ...base,
      type: RiskIndicatorType.PASS_FAIL,
      criteria: { fail: "Not met", pass: "Met" },
    });
    expect(errors.filter((e) => e.property === "criteria")).toEqual([]);
  });

  // The band is optional here rather than forbidden: a registry may describe what
  // partial progress looks like even where the score itself is binary.
  it("accepts a pass_fail indicator that carries a needsWork band", async () => {
    const errors = await errorsFor({
      ...base,
      type: RiskIndicatorType.PASS_FAIL,
      criteria: { fail: "Not met", needsWork: "Partially met", pass: "Met" },
    });
    expect(errors.filter((e) => e.property === "criteria")).toEqual([]);
  });
});

// Same cross-field rule, same validator instance, applied to the update DTO - one test
// to prove it was wired there too, not a full repeat of the matrix above.
describe("RiskProfileIndicatorUpdateDto - criteria/type cross-validation", () => {
  it("rejects a progressive indicator missing needsWork", async () => {
    const instance = plainToInstance(RiskProfileIndicatorUpdateDto, {
      id: "11111111-1111-1111-1111-111111111111",
      description: "x",
      unit: RiskIndicatorUnit.PERCENTAGE,
      type: RiskIndicatorType.PROGRESSIVE,
      criteria: { fail: "Not met", pass: "Met" },
    });
    const errors = await validate(instance);
    expect(errors.some((e) => e.property === "criteria")).toBe(true);
  });
});
