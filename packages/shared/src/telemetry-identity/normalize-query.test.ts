import { describe, expect, it } from "vitest";
import { fingerprintQuery } from "./fingerprints";
import { normalizeQueryText } from "./normalize-query";

const same = (a: string, b: string, system = "postgresql") => expect(fingerprintQuery(a, system)).toBe(fingerprintQuery(b, system));
const different = (a: string, b: string, system = "postgresql") => expect(fingerprintQuery(a, system)).not.toBe(fingerprintQuery(b, system));

describe("query text normalization", () => {
  it("keeps different tables and columns apart when an ORM quotes every name", () => {
    different('SELECT "id" FROM "users" WHERE "id" = $1', 'SELECT "id" FROM "orders" WHERE "id" = $1');
    different('SELECT "name" FROM "users"', 'SELECT "email" FROM "users"');
    different("SELECT `a` FROM `users`", "SELECT `a` FROM `orders`", "mysql");
  });

  it("treats a quoted plain name and the same name unquoted as one query", () => {
    same('SELECT "id" FROM "users" WHERE "id" = 1', "SELECT id FROM users WHERE id = 1");
    same("SELECT `id` FROM `users`", "SELECT id FROM users", "mysql");
  });

  it("keeps a quoted name that needs its quotes", () => {
    different('SELECT * FROM "Users"', "SELECT * FROM users");
  });

  it("ignores comments, even ones a trace id was put in", () => {
    same("/* req=abc123 */ SELECT * FROM t WHERE id = 1", "SELECT * FROM t WHERE id = 1");
    same("SELECT * FROM t WHERE id = 1 -- trace 42", "SELECT * FROM t WHERE id = 1");
  });

  it("does not mistake text inside a string for a comment", () => {
    same("SELECT * FROM t WHERE note = 'a--b' AND id = 1", "SELECT * FROM t WHERE note = 'x' AND id = 2");
    same("SELECT * FROM t WHERE note = '/* hi */' AND id = 1", "SELECT * FROM t WHERE note = 'x' AND id = 2");
    different("SELECT * FROM t WHERE note = 'a--b' AND id = 1", "SELECT * FROM t WHERE note = 'x'");
  });

  it("treats a bind placeholder and a literal as the same query", () => {
    same("SELECT * FROM t WHERE id = $1", "SELECT * FROM t WHERE id = 5");
    same("SELECT * FROM t WHERE id = ?", "SELECT * FROM t WHERE id = 5", "mysql");
    same("SELECT * FROM t WHERE a = $1 AND b = $2", "SELECT * FROM t WHERE a = 1 AND b = 'x'");
  });

  it("treats any list length as one query", () => {
    same("SELECT * FROM t WHERE id IN (1,2,3)", "SELECT * FROM t WHERE id IN (1)");
    same("SELECT * FROM t WHERE id IN ($1,$2,$3)", "SELECT * FROM t WHERE id IN ($1)");
  });

  it("treats a bulk insert of any size as one query", () => {
    same("INSERT INTO t (a, b) VALUES (1, 2), (3, 4), (5, 6)", "INSERT INTO t (a, b) VALUES (7, 8)");
    same("INSERT INTO t (a, b) VALUES ($1, $2), ($3, $4)", "INSERT INTO t (a, b) VALUES ($1, $2)");
    different("INSERT INTO t (a, b) VALUES (1, 2)", "INSERT INTO u (a, b) VALUES (1, 2)");
  });

  it("treats every kind of number as a value", () => {
    same("SELECT * FROM t WHERE n = -1.5e3", "SELECT * FROM t WHERE n = 2");
    same("SELECT * FROM t WHERE n > -5", "SELECT * FROM t WHERE n > 7");
    same("SELECT * FROM t WHERE h = 0xFF", "SELECT * FROM t WHERE h = 1");
  });

  it("does not turn a digit in a name into a value", () => {
    different('SELECT * FROM "table1"', 'SELECT * FROM "table2"');
    different("SELECT * FROM t1 WHERE id = 1", "SELECT * FROM t2 WHERE id = 1");
  });

  it("ignores case, spacing and a trailing semicolon", () => {
    same("select  *  from T where ID = 1;", "SELECT * FROM t WHERE id = 2");
  });

  it("keeps real differences in the statement", () => {
    different("SELECT * FROM t WHERE a = 1", "SELECT * FROM t WHERE b = 1");
    different("SELECT * FROM t WHERE a = 1", "SELECT * FROM t WHERE a > 1");
    different("SELECT a - 1 FROM t", "SELECT a + 1 FROM t");
  });

  it("returns an empty text for an empty query", () => {
    expect(normalizeQueryText("   ")).toBe("");
  });
});
