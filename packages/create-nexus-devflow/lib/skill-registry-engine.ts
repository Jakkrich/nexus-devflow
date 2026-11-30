import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { loadCoreSkillInventory } from "./core-skill-inventory.js";

export interface SkillDetail {
  name: string;
  category: "core" | "extra" | "local-extension";
  description: string;
  version?: string;
  adapters: string[];
  synced: boolean;
  path: string;
}

export interface SkillListResult {
  coreSkills: SkillDetail[];
  extraSkills: SkillDetail[];
  totalCount: number;
}

export interface InstallSkillOptions {
  force?: boolean;
  extrasRoot?: string;
}

export interface InstallResult {
  installedSkills: string[];
  failedSkills: string[];
  details: SkillDetail[];
}

export type DevFlowRole = "dev" | "sa" | "full";

export const DEV_ROLE_SKILLS: readonly string[] = Object.freeze([
  "audit",
  "check", "complete",
  "debug", "devflow-help", "devflow-mode", "explore", "feature", "fix",
  "idea", "implement", "onboard", "overview", "prototype"
]);

export const SA_ROLE_SKILLS: readonly string[] = Object.freeze([
  "audit",
  "devflow-help", "discovery", "explore", "feature", "idea", "overview", "prototype"
]);

export const FULL_ROLE_SKILLS: readonly string[] = Object.freeze([
  "audit",
  "check", "complete",
  "debug", "devflow-help", "devflow-mode", "discovery", "explore", "feature", "fix",
  "idea", "implement", "onboard", "overview", "prototype"
]);

export function getSkillsForRole(role: DevFlowRole, allCoreSkills?: readonly string[]): readonly string[] {
  switch (role) {
    case "sa":
      return SA_ROLE_SKILLS;
    case "dev":
      return DEV_ROLE_SKILLS;
    case "full":
    default:
      return allCoreSkills || FULL_ROLE_SKILLS;
  }
}

export interface ExtrasSkillPreset {
  name: string;
  subpath: string;
  description: string;
}

export const BUNDLED_EXTRAS_SKILLS: Readonly<Record<string, ExtrasSkillPreset>> = Object.freeze({
  "browseros-neo": {
    name: "browseros-neo",
    subpath: "extras/skills/browseros-neo",
    description: "[devflow] Opt-in BrowserOS neo MCP E2E testing, debugging, and ID-traceable evidence workflow"
  }
});

export function getExtrasSkillCatalog(): ExtrasSkillPreset[] {
  return Object.values(BUNDLED_EXTRAS_SKILLS);
}

export function resolveBundledExtrasSkillDir(
  skillName: string,
  options?: { extrasRoot?: string }
): string | null {
  const normalized = skillName.trim().toLowerCase();
  const preset = BUNDLED_EXTRAS_SKILLS[normalized];
  if (!preset) {
    return null;
  }

  const candidates: string[] = [];
  if (options?.extrasRoot) {
    candidates.push(
      path.join(options.extrasRoot, "skills", preset.name),
      path.join(options.extrasRoot, preset.name)
    );
  } else {
    const thisDir = import.meta.dirname;
    // Works from both source (packages/create-nexus-devflow/lib) and compiled (dist/lib)
    candidates.push(
      path.resolve(thisDir, "..", "extras", "skills", preset.name),
      path.resolve(thisDir, "..", "..", "extras", "skills", preset.name),
      path.resolve(thisDir, "..", "..", "..", "extras", "skills", preset.name),
      path.resolve(thisDir, "..", "..", "..", "..", "extras", "skills", preset.name)
    );
  }

  for (const dir of candidates) {
    if (fsSync.existsSync(path.join(dir, "SKILL.md"))) {
      return dir;
    }
  }
  return null;
}

const MANIFEST_PATH = path.join(".nexus", "nexus-devflow.json");
const AGENT_MANIFEST_PATH = "agent-bundle.manifest.json";

export function parseSkillFrontmatter(content: string): { name?: string; description?: string; version?: string } {
  if (!content.startsWith("---")) return {};
  const parts = content.split("---");
  if (parts.length < 3) return {};

  const lines = parts[1].split("\n");
  let name: string | undefined;
  let description: string | undefined;
  let version: string | undefined;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("name:")) {
      name = trimmed.replace("name:", "").trim().replace(/^["']|["']$/g, "");
    } else if (trimmed.startsWith("description:")) {
      description = trimmed.replace("description:", "").trim().replace(/^["']|["']$/g, "");
    } else if (trimmed.startsWith("version:")) {
      version = trimmed.replace("version:", "").trim().replace(/^["']|["']$/g, "");
    }
  }

  const metaMatch = parts[1].match(/version:\s*["']?([^"'\r\n]+)["']?/);
  if (!version && metaMatch) {
    version = metaMatch[1].trim();
  }

  return { name, description, version };
}

export class SkillRegistryEngine {
  constructor(private readonly projectRoot: string) {}

  async readManifest(): Promise<Record<string, unknown> | null> {
    const fullPath = path.join(this.projectRoot, MANIFEST_PATH);
    try {
      const raw = await fs.readFile(fullPath, "utf8");
      return JSON.parse(raw) as Record<string, unknown>;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  private async resolveCoreSkillNames(): Promise<ReadonlySet<string>> {
    try {
      const inventory = await loadCoreSkillInventory(path.join(this.projectRoot, AGENT_MANIFEST_PATH));
      return inventory.nameSet;
    } catch {
      return new Set(FULL_ROLE_SKILLS);
    }
  }

  async list(options?: { role?: DevFlowRole }): Promise<SkillListResult> {
    const coreNameSet = await this.resolveCoreSkillNames();
    const manifest = await this.readManifest();

    const agentsDir = path.join(this.projectRoot, ".agents", "skills");
    const claudeDir = path.join(this.projectRoot, ".claude", "skills");

    const agentsSkills = new Set<string>();
    const claudeSkills = new Set<string>();
    let hasAgentsRoot = false;
    let hasClaudeRoot = false;

    try {
      const entries = await fs.readdir(agentsDir, { withFileTypes: true });
      hasAgentsRoot = true;
      for (const e of entries) {
        if (e.isDirectory()) agentsSkills.add(e.name);
      }
    } catch {
      // ignore
    }

    try {
      const entries = await fs.readdir(claudeDir, { withFileTypes: true });
      hasClaudeRoot = true;
      for (const e of entries) {
        if (e.isDirectory()) claudeSkills.add(e.name);
      }
    } catch {
      // ignore
    }

    const manifestAdapters = Array.isArray(manifest?.adapters)
      ? manifest.adapters.filter((a): a is string => typeof a === "string")
      : [];
    const expectClaude = hasClaudeRoot || manifestAdapters.includes("claude");
    const expectAgents = hasAgentsRoot || manifestAdapters.some((a) => a !== "claude");

    const allSkillNames = new Set([...agentsSkills, ...claudeSkills]);
    const coreSkills: SkillDetail[] = [];
    const extraSkills: SkillDetail[] = [];
    const roleSkills = options?.role ? getSkillsForRole(options.role) : null;

    for (const skillName of allSkillNames) {
      if (roleSkills && !roleSkills.includes(skillName)) {
        continue;
      }

      const inAgents = agentsSkills.has(skillName);
      const inClaude = claudeSkills.has(skillName);

      const adapters: string[] = [];
      if (inAgents) adapters.push(".agents");
      if (inClaude) adapters.push(".claude");

      const synced =
        expectAgents && expectClaude
          ? inAgents && inClaude
          : expectAgents
            ? inAgents
            : expectClaude
              ? inClaude
              : false;

      let description = "";
      let version = "1.0.0";

      const skillPath = inAgents
        ? path.join(agentsDir, skillName, "SKILL.md")
        : path.join(claudeDir, skillName, "SKILL.md");

      try {
        const content = await fs.readFile(skillPath, "utf8");
        const parsed = parseSkillFrontmatter(content);
        if (parsed.description) description = parsed.description;
        if (parsed.version) version = parsed.version;
      } catch {
        // ignore
      }

      const isCore = coreNameSet.has(skillName);
      const isBundledExtra = Object.hasOwn(BUNDLED_EXTRAS_SKILLS, skillName);

      if (isCore) {
        coreSkills.push({
          name: skillName,
          category: "core",
          description,
          version,
          adapters,
          synced,
          path: inAgents ? `.agents/skills/${skillName}` : `.claude/skills/${skillName}`
        });
      } else {
        extraSkills.push({
          name: skillName,
          category: isBundledExtra ? "extra" : "local-extension",
          description,
          version,
          adapters,
          synced,
          path: inAgents ? `.agents/skills/${skillName}` : `.claude/skills/${skillName}`
        });
      }
    }

    coreSkills.sort((a, b) => a.name.localeCompare(b.name));
    extraSkills.sort((a, b) => a.name.localeCompare(b.name));

    return {
      coreSkills,
      extraSkills,
      totalCount: coreSkills.length + extraSkills.length
    };
  }

  async install(skillName: string, options?: InstallSkillOptions): Promise<InstallResult> {
    const normalized = skillName.trim().toLowerCase();
    if (!normalized) {
      throw new Error("Bundled extra skill name is required. Available: browseros-neo.");
    }

    if (/^https?:\/\/|^git@|^ssh:\/\/|\.git$/.test(normalized)) {
      throw new Error(
        `External Git URL skill installation has been removed. Only bundled extras are supported (${Object.keys(BUNDLED_EXTRAS_SKILLS).join(", ")}).`
      );
    }

    const preset = BUNDLED_EXTRAS_SKILLS[normalized];
    if (!preset) {
      const available = Object.keys(BUNDLED_EXTRAS_SKILLS).join(", ");
      throw new Error(
        `Unknown or removed extra skill "${skillName}". Available bundled extras: ${available}.`
      );
    }

    const sourceDir = resolveBundledExtrasSkillDir(preset.name, { extrasRoot: options?.extrasRoot });
    if (!sourceDir) {
      throw new Error(`Bundled extra "${preset.name}" files were not found in this installation.`);
    }

    const targetAgentsSkillDir = path.join(this.projectRoot, ".agents", "skills", preset.name);
    const targetClaudeSkillDir = path.join(this.projectRoot, ".claude", "skills", preset.name);

    await fs.rm(targetAgentsSkillDir, { recursive: true, force: true });
    await fs.rm(targetClaudeSkillDir, { recursive: true, force: true });
    await fs.mkdir(path.dirname(targetAgentsSkillDir), { recursive: true });
    await fs.mkdir(path.dirname(targetClaudeSkillDir), { recursive: true });

    await fs.cp(sourceDir, targetAgentsSkillDir, { recursive: true });
    await fs.cp(sourceDir, targetClaudeSkillDir, { recursive: true });

    const content = await fs.readFile(path.join(sourceDir, "SKILL.md"), "utf8");
    const meta = parseSkillFrontmatter(content);

    const detail: SkillDetail = {
      name: preset.name,
      category: "extra",
      description: meta.description || preset.description,
      version: meta.version || "1.0.0",
      adapters: [".agents", ".claude"],
      synced: true,
      path: `.agents/skills/${preset.name}`
    };

    return {
      installedSkills: [preset.name],
      failedSkills: [],
      details: [detail]
    };
  }

  async sync(): Promise<{ syncedCount: number; skills: string[] }> {
    const agentsDir = path.join(this.projectRoot, ".agents", "skills");
    const claudeDir = path.join(this.projectRoot, ".claude", "skills");

    if (!fsSync.existsSync(agentsDir)) {
      return { syncedCount: 0, skills: [] };
    }

    await fs.rm(claudeDir, { recursive: true, force: true });
    await fs.mkdir(claudeDir, { recursive: true });

    const entries = await fs.readdir(agentsDir, { withFileTypes: true });
    const syncedSkills: string[] = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const src = path.join(agentsDir, entry.name);
        const dst = path.join(claudeDir, entry.name);
        await fs.cp(src, dst, { recursive: true });
        syncedSkills.push(entry.name);
      }
    }

    return {
      syncedCount: syncedSkills.length,
      skills: syncedSkills
    };
  }

  async remove(name: string): Promise<{ removed: boolean }> {
    const coreNameSet = await this.resolveCoreSkillNames();

    if (coreNameSet.has(name)) {
      throw new Error(`Cannot remove Core Skill: "${name}". Core skills are managed by Nexus-DevFlow.`);
    }

    const targetAgentsSkillDir = path.join(this.projectRoot, ".agents", "skills", name);
    const targetClaudeSkillDir = path.join(this.projectRoot, ".claude", "skills", name);

    let removedAny = false;

    if (fsSync.existsSync(targetAgentsSkillDir)) {
      await fs.rm(targetAgentsSkillDir, { recursive: true, force: true });
      removedAny = true;
    }

    if (fsSync.existsSync(targetClaudeSkillDir)) {
      await fs.rm(targetClaudeSkillDir, { recursive: true, force: true });
      removedAny = true;
    }

    return { removed: removedAny };
  }
}
