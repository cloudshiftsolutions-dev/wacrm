import { describe, expect, it } from "vitest";
import {
  APP_CURRENCY,
  CURRENCIES,
  DEFAULT_CURRENCY,
  formatCurrency,
  formatCurrencyShort,
} from "./currency";

describe("formatCurrency", () => {
  it("shows rupees with Indian digit grouping and no paise", () => {
    const out = formatCurrency(123456);
    expect(out).toContain("₹");
    expect(out).toContain("1,23,456");
    expect(out).not.toContain(".00");
  });

  it("shows rupees even for rows stored with another code", () => {
    // Early deals were saved as USD by the old default, but in rupees.
    expect(formatCurrency(1234, "USD")).toBe(formatCurrency(1234, "INR"));
    expect(formatCurrency(1234, "USD")).not.toContain("$");
  });

  it("defaults to the app currency", () => {
    expect(DEFAULT_CURRENCY).toBe("INR");
    expect(formatCurrency(10)).toBe(formatCurrency(10, APP_CURRENCY));
    expect(formatCurrency(10, "")).toBe(formatCurrency(10, APP_CURRENCY));
  });

  it("coerces non-finite values to 0", () => {
    expect(formatCurrency(Number.NaN)).toContain("0");
  });

  it("never throws on a malformed stored code (no DB CHECK on deals.currency)", () => {
    for (const bad of ["United States", "US", "USDD", "12", "u$d"]) {
      expect(() => formatCurrency(1234, bad)).not.toThrow();
      expect(formatCurrency(1234, bad)).toContain("1,234");
    }
  });

  it("offers only rupees in pickers", () => {
    expect(CURRENCIES.map((c) => c.code)).toEqual(["INR"]);
  });
});

describe("formatCurrencyShort", () => {
  it("abbreviates with the rupee symbol", () => {
    expect(formatCurrencyShort(2_500_000)).toBe("₹2.5M");
    expect(formatCurrencyShort(3_400, "USD")).toBe("₹3.4k");
    expect(formatCurrencyShort(900)).toBe("₹900");
  });
});
