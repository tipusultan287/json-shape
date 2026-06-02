import test from "node:test";
import assert from "node:assert/strict";
import { render } from "../dist/cli.js";

test("renders TypeScript interfaces with optional fields", () => {
  const output = render([
    { id: 1, name: "Ada", active: true },
    { id: 2, name: "Grace" }
  ], "typescript", "User");

  assert.match(output, /export interface UserItem/);
  assert.match(output, /"active"\?: boolean;/);
  assert.match(output, /export type User = UserItem\[\];/);
});

test("renders JSON Schema", () => {
  const output = render({ id: 1, tags: ["a"] }, "schema", "Thing");
  const schema = JSON.parse(output);
  assert.equal(schema.title, "Thing");
  assert.equal(schema.properties.tags.type, "array");
});

test("renders Markdown documentation table", () => {
  const output = render({ user: { id: 1, name: "Ada" } }, "table", "User");
  assert.match(output, /\| \$\.user\.id \| number \| yes \|/);
});
