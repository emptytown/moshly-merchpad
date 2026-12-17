import { describe, expect, it } from "vitest";
import { issuedForThisApp } from "./session";

describe("SSO app check", () => {
  it("accepts only tokens the hub issued for MerchPad", () => {
    expect(issuedForThisApp({ app: "merchpad" })).toBe(true);
    for (const app of ["quote", "fifthsense", "MerchPad", "", null, undefined]) {
      expect(issuedForThisApp({ app })).toBe(false);
    }
    expect(issuedForThisApp({})).toBe(false);
    expect(issuedForThisApp(null)).toBe(false);
  });
});
