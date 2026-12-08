import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const configSource = fs.readFileSync(
  path.join(repoRoot, "packages", "create-nexus-devflow", "lib", "project-config.ts"),
  "utf8"
);
const referencePages = fs.readFileSync(
  path.join(repoRoot, "scripts", "data", "reference-pages.ts"),
  "utf8"
);
const schemaPath = path.join(repoRoot, "schemas", "config.schema.json");

/** Reads `type <Name> = "a" | "b" ...;` out of project-config.ts. */
function readUnion(typeName: string): string[] {
  const match = configSource.match(new RegExp(`type\\s+${typeName}\\s*=\\s*([^;]+);`));
  assert.ok(match, `could not find type ${typeName} in project-config.ts`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
}

test("the documented execution.tier values are exactly the ones the validator accepts", () => {
  const tiers = readUnion("ExecutionTierPolicy");
  assert.deepEqual(tiers, ["auto", "docs", "standard", "high-risk"]);

  const tierLine = referencePages
    .split(/\r?\n/)
    .find((line) => line.includes('"tier"') && line.includes("//"));
  assert.ok(tierLine, "reference-pages.ts has no documented tier line");

  // Every accepted value is documented, and nothing rejected is offered.
  for (const tier of tiers) {
    assert.ok(tierLine.includes(`"${tier}"`), `tier "${tier}" is accepted by code but not documented`);
  }
  assert.doesNotMatch(
    tierLine,
    /["']manual["']/,
    "the docs must not offer a tier the validator rejects (manual)"
  );
});

test("the documented delivery.gate values are exactly the four the validator accepts", () => {
  const gates = readUnion("DeliveryGatePolicy");
  assert.equal(gates.length, 4);

  const gateLine = referencePages
    .split(/\r?\n/)
    .find((line) => line.includes('"gate"') && line.includes("//"));
  assert.ok(gateLine, "reference-pages.ts has no documented gate line");

  for (const gate of gates) {
    assert.ok(gateLine.includes(gate), `delivery.gate "${gate}" is accepted by code but not documented`);
  }
});

test("the published config schema exists, parses, and matches the code enums", () => {
  assert.ok(
    fs.existsSync(schemaPath),
    "schemas/config.schema.json is referenced by the docs, so it must exist in the repo"
  );

  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as {
    properties?: {
      execution?: { properties?: { tier?: { enum?: string[] } } };
      delivery?: { properties?: { gate?: { enum?: string[] } } };
    };
  };

  const schemaTiers = schema.properties?.execution?.properties?.tier?.enum ?? [];
  const schemaGates = schema.properties?.delivery?.properties?.gate?.enum ?? [];

  assert.deepEqual(
    [...schemaTiers].sort(),
    [...readUnion("ExecutionTierPolicy")].sort(),
    "schema execution.tier enum drifted from project-config.ts"
  );
  assert.deepEqual(
    [...schemaGates].sort(),
    [...readUnion("DeliveryGatePolicy")].sort(),
    "schema delivery.gate enum drifted from project-config.ts"
  );
});

test("the docs point at the schema with an https URL that matches the in-repo file", () => {
  const match = referencePages.match(/"\$schema":\s*"([^"]+)"/);
  assert.ok(match, "the config example must show a $schema pointer or none at all");
  const url = match[1];

  assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/.+\/schemas\/config\.schema\.json$/);
  assert.ok(url.includes("/main/"), "the pointer should follow the default branch so it stays reachable");
});
