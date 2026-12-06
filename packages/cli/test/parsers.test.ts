import { describe, expect, test } from "vitest";

import {
  parseIdentitySpec,
  parseInteger,
  parseOutputFormat,
  parsePeriodOptions,
  parseRawRoleFilter,
  parseReportKindFilter,
} from "../src/utils/parsers.js";

describe("CLI parsers", () => {
  test("parses valid Git identity strings", () => {
    expect(parseIdentitySpec("Alice Zhang <alice@example.com>")).toEqual({
      name: "Alice Zhang",
      email: "alice@example.com",
    });
    expect(() => parseIdentitySpec("Alice Zhang")).toThrow(/Invalid author identity/);
    expect(() => parseIdentitySpec("Alice <not-an-email>")).toThrow(/email/i);
  });

  test("requires --start and --end together", () => {
    expect(parsePeriodOptions(undefined, undefined)).toBeUndefined();
    expect(parsePeriodOptions("2026-08-17", "2026-08-23")).toEqual({
      start: "2026-08-17",
      end: "2026-08-23",
    });
    expect(() => parsePeriodOptions("2026-08-17", undefined)).toThrow(/must be provided together/);
    expect(() => parsePeriodOptions(undefined, "2026-08-23")).toThrow(/must be provided together/);
  });

  test("validates output format and report filters", () => {
    expect(parseOutputFormat("json")).toBe("json");
    expect(parseOutputFormat("human")).toBe("human");
    expect(() => parseOutputFormat("yaml")).toThrow(/Unsupported output format/);

    expect(parseReportKindFilter("summary")).toBe("summary");
    expect(parseReportKindFilter("raw")).toBe("raw");
    expect(parseReportKindFilter("all")).toBe("all");
    expect(() => parseReportKindFilter("other")).toThrow(/Unsupported report kind/);

    expect(parseRawRoleFilter("project")).toBe("project");
    expect(() => parseRawRoleFilter("bad")).toThrow(/Unsupported raw role/);

    expect(parseInteger("42", "limit")).toBe(42);
    expect(() => parseInteger("12.5", "limit")).toThrow(/Invalid limit/);
  });
});
