#!/usr/bin/env node
import { readFileSync } from "node:fs";

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

type Shape =
  | { kind: "null" }
  | { kind: "boolean" }
  | { kind: "number" }
  | { kind: "string" }
  | { kind: "array"; item: Shape }
  | { kind: "object"; fields: Record<string, { shape: Shape; optional: boolean }> }
  | { kind: "union"; variants: Shape[] }
  | { kind: "unknown" };

type Format = "typescript" | "schema" | "table";

function usage(): string {
  return `JSON Shape

Usage:
  json-shape [file] [--format typescript|schema|table] [--name Name]

Options:
  --format   Output format. Default: typescript
  --name     Root type/schema name. Default: Root
  -h, --help Show help
`;
}

function parseArgs(argv: string[]): { file?: string; format: Format; name: string; help: boolean } {
  const parsed = { file: undefined as string | undefined, format: "typescript" as Format, name: "Root", help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") parsed.help = true;
    else if (arg === "--format") {
      const value = argv[index + 1] as Format | undefined;
      if (!value || !["typescript", "schema", "table"].includes(value)) {
        throw new Error("--format must be typescript, schema, or table");
      }
      parsed.format = value;
      index += 1;
    } else if (arg === "--name") {
      const value = argv[index + 1];
      if (!value) throw new Error("--name requires a value");
      parsed.name = value;
      index += 1;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      parsed.file = arg;
    }
  }

  return parsed;
}

function shapeOf(value: JsonValue): Shape {
  if (value === null) return { kind: "null" };
  if (Array.isArray(value)) {
    return { kind: "array", item: value.length === 0 ? { kind: "unknown" } : mergeMany(value.map(shapeOf)) };
  }
  if (typeof value === "object") {
    const fields: Record<string, { shape: Shape; optional: boolean }> = {};
    for (const [key, child] of Object.entries(value)) {
      fields[key] = { shape: shapeOf(child), optional: false };
    }
    return { kind: "object", fields };
  }
  if (typeof value === "boolean") return { kind: "boolean" };
  if (typeof value === "number") return { kind: "number" };
  return { kind: "string" };
}

function signature(shape: Shape): string {
  if (shape.kind === "array") return `array:${signature(shape.item)}`;
  if (shape.kind === "object") return `object:${Object.keys(shape.fields).sort().join(",")}`;
  if (shape.kind === "union") return `union:${shape.variants.map(signature).sort().join("|")}`;
  return shape.kind;
}

function mergeMany(shapes: Shape[]): Shape {
  return shapes.reduce((merged, shape) => mergeShapes(merged, shape), { kind: "unknown" } as Shape);
}

function mergeShapes(left: Shape, right: Shape): Shape {
  if (left.kind === "unknown") return right;
  if (right.kind === "unknown") return left;
  if (left.kind === "union") return addVariant(left.variants, right);
  if (right.kind === "union") return addVariant([left], right);
  if (left.kind === right.kind) {
    if (left.kind === "array" && right.kind === "array") {
      return { kind: "array", item: mergeShapes(left.item, right.item) };
    }
    if (left.kind === "object" && right.kind === "object") {
      const fields: Record<string, { shape: Shape; optional: boolean }> = {};
      const keys = new Set([...Object.keys(left.fields), ...Object.keys(right.fields)]);
      for (const key of keys) {
        const l = left.fields[key];
        const r = right.fields[key];
        if (l && r) fields[key] = { shape: mergeShapes(l.shape, r.shape), optional: l.optional || r.optional };
        else if (l) fields[key] = { shape: l.shape, optional: true };
        else if (r) fields[key] = { shape: r.shape, optional: true };
      }
      return { kind: "object", fields };
    }
    return left;
  }
  return addVariant([left], right);
}

function addVariant(variants: Shape[], next: Shape): Shape {
  const flattened = next.kind === "union" ? next.variants : [next];
  const map = new Map<string, Shape>();
  for (const variant of [...variants, ...flattened]) map.set(signature(variant), variant);
  return { kind: "union", variants: [...map.values()] };
}

function typeName(path: string[]): string {
  return path.map((part) => part.replace(/(^|_|\s|-)(\w)/g, (_, __, c: string) => c.toUpperCase())).join("");
}

function renderType(shape: Shape, name: string, path: string[] = [name], declarations: string[] = []): string {
  if (shape.kind === "object") {
    const currentName = typeName(path);
    const lines = [`export interface ${currentName} {`];
    for (const [key, field] of Object.entries(shape.fields)) {
      const childPath = [...path, key];
      const type = renderTypeRef(field.shape, childPath, declarations);
      lines.push(`  ${JSON.stringify(key)}${field.optional ? "?" : ""}: ${type};`);
    }
    lines.push("}");
    declarations.unshift(lines.join("\n"));
    return declarations.join("\n\n");
  }

  declarations.unshift(`export type ${typeName(path)} = ${renderTypeRef(shape, path, declarations)};`);
  return declarations.join("\n\n");
}

function renderTypeRef(shape: Shape, path: string[], declarations: string[]): string {
  switch (shape.kind) {
    case "null": return "null";
    case "boolean": return "boolean";
    case "number": return "number";
    case "string": return "string";
    case "unknown": return "unknown";
    case "array": return `${renderTypeRef(shape.item, [...path, "item"], declarations)}[]`;
    case "union": return shape.variants.map((variant) => renderTypeRef(variant, path, declarations)).join(" | ");
    case "object": {
      const name = typeName(path);
      renderType(shape, name, path, declarations);
      return name;
    }
  }
}

function renderSchema(shape: Shape): Record<string, unknown> {
  switch (shape.kind) {
    case "null": return { type: "null" };
    case "boolean": return { type: "boolean" };
    case "number": return { type: "number" };
    case "string": return { type: "string" };
    case "unknown": return {};
    case "array": return { type: "array", items: renderSchema(shape.item) };
    case "union": return { anyOf: shape.variants.map(renderSchema) };
    case "object": {
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [key, field] of Object.entries(shape.fields)) {
        properties[key] = renderSchema(field.shape);
        if (!field.optional) required.push(key);
      }
      return { type: "object", properties, required };
    }
  }
}

function describe(shape: Shape): string {
  switch (shape.kind) {
    case "array": return `${describe(shape.item)}[]`;
    case "object": return "object";
    case "union": return shape.variants.map(describe).join(" | ");
    default: return shape.kind;
  }
}

function tableRows(shape: Shape, prefix = "$"): Array<[string, string, string]> {
  if (shape.kind === "array") return tableRows(shape.item, `${prefix}[]`);
  if (shape.kind !== "object") return [[prefix, describe(shape), "yes"]];

  const rows: Array<[string, string, string]> = [];
  for (const [key, field] of Object.entries(shape.fields)) {
    const path = `${prefix}.${key}`;
    rows.push([path, describe(field.shape), field.optional ? "no" : "yes"]);
    if (field.shape.kind === "object" || field.shape.kind === "array") rows.push(...tableRows(field.shape, path));
  }
  return rows;
}

function renderTable(shape: Shape): string {
  const rows = tableRows(shape);
  return [
    "| Path | Type | Required |",
    "| --- | --- | --- |",
    ...rows.map(([path, type, required]) => `| ${path} | ${type} | ${required} |`)
  ].join("\n");
}

export function render(value: JsonValue, format: Format, name = "Root"): string {
  const shape = shapeOf(value);
  if (format === "schema") {
    const schema = renderSchema(shape);
    return JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", title: name, ...schema }, null, 2);
  }
  if (format === "table") return renderTable(shape);
  return renderType(shape, name);
}

function readStdin(): string {
  return readFileSync(0, "utf8");
}

export function main(argv = process.argv.slice(2)): number {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      console.log(usage());
      return 0;
    }

    const raw = args.file ? readFileSync(args.file, "utf8") : readStdin();
    const value = JSON.parse(raw) as JsonValue;
    console.log(render(value, args.format, args.name));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(usage());
    return 2;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
