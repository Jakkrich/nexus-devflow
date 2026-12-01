import path from "node:path";

export const VALID_ADAPTERS = [
  "antigravity",
  "codex",
  "claude",
  "copilot",
  "opencode",
  "grok"
] as const;

export type ValidAdapter = (typeof VALID_ADAPTERS)[number];

export const ADAPTER_ALIASES: Readonly<Record<string, ValidAdapter>> = {
  cursor: "grok"
};

export const ADAPTER_CLI_CHOICES: Set<string> = new Set([
  ...VALID_ADAPTERS,
  ...Object.keys(ADAPTER_ALIASES),
  "both",
  "all"
]);

const AGENTS_SKILLS_DIR = path.join(".agents", "skills");
const CLAUDE_SKILLS_DIR = path.join(".claude", "skills");

export const ADAPTER_SKILLS_PATHS: Record<ValidAdapter, string> = {
  antigravity: AGENTS_SKILLS_DIR,
  codex: AGENTS_SKILLS_DIR,
  claude: CLAUDE_SKILLS_DIR,
  copilot: AGENTS_SKILLS_DIR,
  opencode: AGENTS_SKILLS_DIR,
  grok: AGENTS_SKILLS_DIR
};

export const MANAGED_ADAPTER_ROOTS: Record<ValidAdapter, string[]> = {
  antigravity: [".agents/skills"],
  codex: [".agents/skills"],
  claude: [".claude/skills"],
  copilot: [".agents/skills"],
  opencode: [".agents/skills"],
  grok: [".agents/skills"]
};

export const AGENTS_DIR_ADAPTERS: readonly ValidAdapter[] = VALID_ADAPTERS.filter(
  (adapter) => adapter !== "claude"
);

function isValidAdapter(value: string): value is ValidAdapter {
  return (VALID_ADAPTERS as readonly string[]).includes(value);
}

/**
 * Normalize a raw adapter identifier or alias (e.g. `cursor` -> `grok`) at a boundary.
 */
export function normalizeLogicalAdapter(value: string | undefined): ValidAdapter | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const aliased = Object.hasOwn(ADAPTER_ALIASES, normalized)
    ? ADAPTER_ALIASES[normalized]
    : undefined;
  if (aliased) {
    return aliased;
  }

  return isValidAdapter(normalized) ? normalized : null;
}

/**
 * Resolve a CLI/update adapter mode string into concrete logical adapters.
 */
export function resolveAdapterList(adapter?: string): ValidAdapter[] {
  if (!adapter || adapter === "both" || adapter === "all") {
    return ["codex", "claude", "copilot", "antigravity", "opencode", "grok"];
  }

  const normalized = normalizeLogicalAdapter(adapter);
  if (normalized === "antigravity") {
    return ["antigravity", "codex"];
  }

  if (normalized) {
    return [normalized];
  }

  throw new Error(`Unknown adapter mode: ${adapter}`);
}
