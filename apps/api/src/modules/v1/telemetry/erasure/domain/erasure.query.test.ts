import { describe, expect, it } from "vitest";
import { quickwitTerm } from "../../../../../common/quickwit/query";
import { erasureQuery } from "./erasure.query";

describe("erasureQuery", () => {
  it("covers a whole organization when no project is given", () => {
    expect(erasureQuery("org-1", null)).toBe(quickwitTerm("org_id", "org-1"));
  });

  it("covers only one project of the organization when a project is given", () => {
    const query = erasureQuery("org-1", "proj-1");

    expect(query).toContain(quickwitTerm("org_id", "org-1"));
    expect(query).toContain(quickwitTerm("project_id", "proj-1"));
  });

  it("never lets an id widen the query", () => {
    expect(erasureQuery("org-1", 'x" OR org_id:"org-2')).not.toContain(' OR org_id:"org-2"');
  });
});
