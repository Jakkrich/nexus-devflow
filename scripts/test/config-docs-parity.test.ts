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

/**
 * Every enum in the published schema, mapped to the union type that governs it.
 * `ProjectConfigState` ("defaults" | "invalid" | "project") is deliberately absent:
 * it is an internal reader state, never a value a user writes into config.json.
 */
const SCHEMA_ENUM_TO_UNION: Record<string, string> = {
  "properties.workflow.properties.role": "RolePolicy",
  "properties.workflow.properties.stepReview": "StepReviewPolicy",
  "properties.workflow.properties.checkpointCommits": "CheckpointCommitPolicy",
  "properties.verification.properties.logicTests": "LogicTestPolicy",
  "properties.verification.properties.uiEvidence": "UiEvidencePolicy",
  "properties.review.properties.independentExecution": "IndependentReviewExecution",
  "properties.execution.properties.tier": "ExecutionTierPolicy",
  "properties.delivery.properties.gate": "DeliveryGatePolicy",
  "definitions.qualityGatePolicy.properties.specCheck": "SpecCheckGatePolicy",
  "definitions.qualityGatePolicy.properties.audit": "AuditGatePolicy",
  "definitions.qualityGatePolicy.properties.independentReview": "IndependentReviewGatePolicy",
  "definitions.qualityGatePolicy.properties.check": "CheckGatePolicy",
  "definitions.qualityGatePolicy.properties.tryGuide": "TryGuideGatePolicy"
};

/** Collects `path -> enum` for every node that declares one. */
function collectSchemaEnums(node: unknown, prefix = "", found = new Map<string, string[]>()): Map<string, string[]> {
  if (!node || typeof node !== "object") return found;
  const record = node as Record<string, unknown>;
  if (Array.isArray(record.enum)) {
    found.set(prefix, record.enum as string[]);
  }
  for (const [key, value] of Object.entries(record)) {
    if (key === "enum") continue;
    collectSchemaEnums(value, prefix ? `${prefix}.${key}` : key, found);
  }
  return found;
}

test("every enum in the published schema matches the union type that governs it", () => {
  assert.ok(
    fs.existsSync(schemaPath),
    "schemas/config.schema.json is referenced by the docs, so it must exist in the repo"
  );

  const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as unknown;
  const schemaEnums = collectSchemaEnums(schema);

  // A new enum must be mapped, or this test would silently stop covering it.
  const unmapped = [...schemaEnums.keys()].filter((schemaPath) => !SCHEMA_ENUM_TO_UNION[schemaPath]);
  assert.deepEqual(unmapped, [], `schema enum(s) with no union mapping: ${unmapped.join(", ")}`);

  // And a mapping must not point at an enum the schema no longer has.
  const stale = Object.keys(SCHEMA_ENUM_TO_UNION).filter((schemaPath) => !schemaEnums.has(schemaPath));
  assert.deepEqual(stale, [], `mapping points at removed schema enum(s): ${stale.join(", ")}`);

  assert.equal([...schemaEnums.keys()].length, 13, "expected 13 enums in the config schema");

  for (const [schemaPath, schemaValues] of schemaEnums) {
    const unionType = SCHEMA_ENUM_TO_UNION[schemaPath];
    assert.deepEqual(
      [...schemaValues].sort(),
      [...readUnion(unionType)].sort(),
      `${schemaPath} enum drifted from ${unionType} in project-config.ts`
    );
  }
});

test("the docs point at the schema with an https URL that matches the in-repo file", () => {
  const match = referencePages.match(/"\$schema":\s*"([^"]+)"/);
  assert.ok(match, "the config example must show a $schema pointer or none at all");
  const url = match[1];

  assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/.+\/schemas\/config\.schema\.json$/);
  assert.ok(url.includes("/main/"), "the pointer should follow the default branch so it stays reachable");
});
