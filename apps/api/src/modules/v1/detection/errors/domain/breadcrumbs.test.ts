import { describe, expect, it } from "vitest";
import { breadcrumbsOf, withoutBreadcrumbs } from "./breadcrumbs";
import { errorFingerprint } from "./error-fingerprint";
import { occurrencesOf } from "./error-groups";

describe("breadcrumbsOf", () => {
  it("reads well formed breadcrumbs in order", () => {
    const out = breadcrumbsOf({
      breadcrumbs: [
        { type: "navigation", message: "to /cart", timestamp: "2026-11-14T10:00:00.000Z", data: { to: "/cart" } },
        { type: "click", message: "pay" },
      ],
    });
    expect(out).toEqual([
      { type: "navigation", message: "to /cart", timestamp: "2026-11-14T10:00:00.000Z", data: { to: "/cart" } },
      { type: "click", message: "pay", timestamp: "", data: {} },
    ]);
  });

  it.each([[undefined], [null], ["text"], [{}], [7]])("returns nothing for %j", (value) => {
    expect(breadcrumbsOf({ breadcrumbs: value })).toEqual([]);
  });

  it("drops entries that are not objects or have no type", () => {
    expect(breadcrumbsOf({ breadcrumbs: ["x", null, 3, { message: "no type" }, { type: "" }, { type: "ok" }] }).map((crumb) => crumb.type)).toEqual(["ok"]);
  });

  it("ignores data that is not an object and text that is not a string", () => {
    expect(breadcrumbsOf({ breadcrumbs: [{ type: "x", message: 4, timestamp: {}, data: [1, 2] }] })).toEqual([
      { type: "x", message: "", timestamp: "", data: {} },
    ]);
  });

  it("keeps only the newest 50 and bounds long text", () => {
    const many = Array.from({ length: 70 }, (_, index) => ({ type: "click", message: `c${index}` }));
    const out = breadcrumbsOf({ breadcrumbs: many });
    expect(out).toHaveLength(50);
    expect(out[0]!.message).toBe("c20");
    expect(breadcrumbsOf({ breadcrumbs: [{ type: "x", message: "a".repeat(900) }] })[0]!.message).toHaveLength(500);
  });
});

describe("occurrences carry breadcrumbs", () => {
  const source = { id: "1", timestamp: "2026-11-14T10:00:00.000Z", service: "web", level: "error", message: "boom", attributes: { release: "1.0", breadcrumbs: [{ type: "click", message: "pay" }] } };

  it("returns them on the matching occurrence and takes them out of the attribute bag", () => {
    const [occurrence] = occurrencesOf([source], errorFingerprint(source), 10);
    expect(occurrence!.breadcrumbs).toEqual([{ type: "click", message: "pay", timestamp: "", data: {} }]);
    expect(occurrence!.attributes).toEqual({ release: "1.0" });
  });

  it("leaves other attributes alone", () => {
    expect(withoutBreadcrumbs({ a: 1, breadcrumbs: [] })).toEqual({ a: 1 });
  });
});
