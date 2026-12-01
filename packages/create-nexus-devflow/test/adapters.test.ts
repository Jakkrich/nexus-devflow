import assert from "node:assert/strict";
import test from "node:test";
import { parseArgs } from "../bin/create-nexus-devflow.js";
import {
  ADAPTER_CLI_CHOICES,
  ADAPTER_SKILLS_PATHS,
  AGENTS_DIR_ADAPTERS,
  MANAGED_ADAPTER_ROOTS,
  normalizeLogicalAdapter,
  resolveAdapterList,
  VALID_ADAPTERS
} from "../lib/adapters.js";

test("normalizeLogicalAdapter normalizes grok and cursor alias to grok", () => {
  for (const adapter of VALID_ADAPTERS) {
    assert.equal(normalizeLogicalAdapter(adapter), adapter);
    assert.equal(normalizeLogicalAdapter(`  ${adapter.toUpperCase()}  `), adapter);
  }

  assert.equal(normalizeLogicalAdapter("cursor"), "grok");
  assert.equal(normalizeLogicalAdapter("  Cursor  "), "grok");
  assert.equal(normalizeLogicalAdapter(undefined), null);
  assert.equal(normalizeLogicalAdapter(""), null);
  assert.equal(normalizeLogicalAdapter("   "), null);
  assert.equal(normalizeLogicalAdapter("both"), null);
  assert.equal(normalizeLogicalAdapter("all"), null);
  assert.equal(normalizeLogicalAdapter("unknown"), null);
});

test("adapters registry includes grok and cursor CLI choices", () => {
  assert.ok(VALID_ADAPTERS.includes("grok"));
  assert.ok(AGENTS_DIR_ADAPTERS.includes("grok"));
  assert.equal(ADAPTER_SKILLS_PATHS.grok, ADAPTER_SKILLS_PATHS.codex);
  assert.deepEqual(MANAGED_ADAPTER_ROOTS.grok, [".agents/skills"]);
  assert.ok(ADAPTER_CLI_CHOICES.has("grok"));
  assert.ok(ADAPTER_CLI_CHOICES.has("cursor"));
  assert.ok(ADAPTER_CLI_CHOICES.has("both"));
  assert.ok(ADAPTER_CLI_CHOICES.has("all"));
  assert.deepEqual(resolveAdapterList("grok"), ["grok"]);
  assert.deepEqual(resolveAdapterList("cursor"), ["grok"]);
  assert.deepEqual(resolveAdapterList("antigravity"), ["antigravity", "codex"]);
  assert.deepEqual(resolveAdapterList("all"), ["codex", "claude", "copilot", "antigravity", "opencode", "grok"]);
});

test("CLI parseArgs supports --grok, --cursor, --adapter grok, and --adapter cursor", () => {
  assert.equal(parseArgs(["--grok"]).adapter, "grok");
  assert.equal(parseArgs(["--cursor"]).adapter, "grok");
  assert.equal(parseArgs(["--adapter", "grok"]).adapter, "grok");
  assert.equal(parseArgs(["--adapter=grok"]).adapter, "grok");
  assert.equal(parseArgs(["--adapter", "cursor"]).adapter, "grok");
  assert.equal(parseArgs(["--adapter=cursor"]).adapter, "grok");
  assert.equal(parseArgs(["--adapter", "CURSOR"]).adapter, "grok");
  assert.equal(parseArgs(["--adapter", "all"]).adapter, "all");
  assert.equal(parseArgs(["--adapter", "both"]).adapter, "both");

  assert.throws(() => parseArgs(["--adapter", "unknown"]), /Invalid --adapter value/);
  assert.throws(() => parseArgs(["--adapter=unknown"]), /Invalid --adapter value/);
});
