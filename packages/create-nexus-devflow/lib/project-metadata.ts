import fs from "node:fs/promises";
import path from "node:path";

import {
  ADAPTER_SKILLS_PATHS,
  normalizeLogicalAdapter,
  VALID_ADAPTERS,
  type ValidAdapter
} from "./adapters.js";
import { findProjectRoot } from "./project-root.js";
import { readManifest } from "./update.js";

const PROJECT_STATE_SCHEMA_VERSION = 1 as const;
type ProjectAdapter = ValidAdapter;

interface ProjectWarning {
  code: "invalid_manifest";
  message: string;
}

interface ProjectMetadata {
  schemaVersion: typeof PROJECT_STATE_SCHEMA_VERSION;
  project: {
    name: string;
    root: string;
  };
  devflow: {
    version: string | null;
    adapters: ProjectAdapter[];
  };
  warnings: ProjectWarning[];
}

const ADAPTER_PATHS: Record<ProjectAdapter, string> = ADAPTER_SKILLS_PATHS;

async function readProjectMetadata(
  startPath: string = process.cwd()
): Promise<ProjectMetadata> {
  const projectRoot = await findProjectRoot(startPath);

  if (!projectRoot) {
    throw new Error(`No Nexus-DevFlow project found from: ${path.resolve(startPath)}`);
  }

  const warnings: ProjectWarning[] = [];
  let manifest = null;

  try {
    manifest = await readManifest(projectRoot);
  } catch (error: unknown) {
    warnings.push({
      code: "invalid_manifest",
      message: error instanceof Error ? error.message : String(error)
    });
  }

  let projectVersion = manifest?.version || null;
  if (!projectVersion) {
    try {
      const packageJsonPath = path.join(projectRoot, "package.json");
      const packageContent = await fs.readFile(packageJsonPath, "utf8");
      const pkg = JSON.parse(packageContent) as { version?: string };
      if (pkg.version) {
        projectVersion = pkg.version;
      }
    } catch {
      // Ignore fallback failure
    }
  }

  return {
    schemaVersion: PROJECT_STATE_SCHEMA_VERSION,
    project: {
      name: path.basename(projectRoot),
      root: projectRoot
    },
    devflow: {
      version: projectVersion,
      adapters: await detectAdapters(projectRoot, manifest?.adapters)
    },
    warnings
  };
}

async function detectAdapters(
  projectRoot: string,
  manifestAdapters?: readonly string[]
): Promise<ProjectAdapter[]> {
  if (manifestAdapters) {
    const normalized = new Set(
      manifestAdapters
        .map((adapter) => normalizeLogicalAdapter(adapter))
        .filter((adapter): adapter is ProjectAdapter => adapter !== null)
    );
    return VALID_ADAPTERS.filter((adapter) => normalized.has(adapter));
  }

  const adapters: ProjectAdapter[] = [];

  for (const adapter of ["codex", "claude"] as const) {
    if (await isDirectory(path.join(projectRoot, ADAPTER_PATHS[adapter]))) {
      adapters.push(adapter);
    }
  }

  return adapters;
}

async function isDirectory(targetPath: string): Promise<boolean> {
  try {
    return (await fs.lstat(targetPath)).isDirectory();
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (code === "ENOENT" || code === "ENOTDIR") {
      return false;
    }

    throw error;
  }
}

function getErrorCode(error: unknown): string | undefined {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}

export {
  PROJECT_STATE_SCHEMA_VERSION,
  detectAdapters,
  readProjectMetadata
};

export type { ProjectAdapter, ProjectMetadata, ProjectWarning };
