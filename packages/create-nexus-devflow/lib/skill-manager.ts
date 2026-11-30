import {
  SkillRegistryEngine,
  type SkillDetail,
  type SkillListResult,
  type InstallSkillOptions,
  type InstallResult,
  type DevFlowRole,
  DEV_ROLE_SKILLS,
  SA_ROLE_SKILLS,
  FULL_ROLE_SKILLS,
  getSkillsForRole,
  type ExtrasSkillPreset,
  BUNDLED_EXTRAS_SKILLS,
  getExtrasSkillCatalog,
  resolveBundledExtrasSkillDir,
  parseSkillFrontmatter
} from "./skill-registry-engine.js";

export {
  SkillRegistryEngine,
  type SkillDetail,
  type SkillListResult,
  type InstallSkillOptions,
  type InstallResult,
  type DevFlowRole,
  DEV_ROLE_SKILLS,
  SA_ROLE_SKILLS,
  FULL_ROLE_SKILLS,
  getSkillsForRole,
  type ExtrasSkillPreset,
  BUNDLED_EXTRAS_SKILLS,
  getExtrasSkillCatalog,
  resolveBundledExtrasSkillDir,
  parseSkillFrontmatter
};

function getEngine(projectRoot: string): SkillRegistryEngine {
  return new SkillRegistryEngine(projectRoot);
}

export async function listInstalledSkills(projectRoot: string): Promise<SkillListResult> {
  return getEngine(projectRoot).list();
}

export async function installExtrasSkill(
  projectRoot: string,
  name: string,
  options?: InstallSkillOptions
): Promise<SkillDetail> {
  const result = await getEngine(projectRoot).install(name, options);
  return result.details[0];
}

export async function removeExtraSkill(projectRoot: string, name: string): Promise<boolean> {
  const res = await getEngine(projectRoot).remove(name);
  return res.removed;
}

export async function syncSkills(projectRoot: string): Promise<{ syncedCount: number; skills: string[] }> {
  return getEngine(projectRoot).sync();
}

export interface InstallExtrasOptions {
  force?: boolean;
  extrasRoot?: string;
}

export async function installExtrasSkills(
  projectRoot: string,
  skillNames: readonly string[],
  options?: InstallExtrasOptions
): Promise<SkillDetail[]> {
  const uniqueNames = Array.from(new Set(skillNames.map((n) => n.trim()).filter(Boolean)));
  const installedList: SkillDetail[] = [];

  for (const name of uniqueNames) {
    installedList.push(
      await installExtrasSkill(projectRoot, name, {
        force: options?.force ?? true,
        extrasRoot: options?.extrasRoot
      })
    );
  }

  return installedList;
}
