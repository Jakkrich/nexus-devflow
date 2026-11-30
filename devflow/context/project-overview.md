# Project Overview & Source of Truth

<!-- devflow:source-hash 425e5f0379d23fb742c1051094605ed93a690fef4b83214642f2a82b0e023da7 -->

> Living context artifact generated via `/overview` on 2026-11-30T13:50:55.372Z.

## 1. Project Purpose & Target Users

Nexus-DevFlow ช่วย solo developer, ทีมขนาดเล็ก และ maintainer ที่ใช้ AI coding assistants หลายตัวให้ส่งต่องานกันได้ผ่าน workflow แบบ spec-driven ซึ่งเก็บแผน สถานะ หลักฐานตรวจสอบ และประวัติไว้ใน Git repository เดียวกัน แทนการพึ่งพาบริบทในแชตหรือ prompt เฉพาะเครื่อง

---

## 2. Architecture & Directory Layout

- **Language / Runtime**: TypeScript, ESM, Node.js `>=18.17`
- **Distribution**: npm CLI / overlay installer พร้อม static documentation
- **Adapters**: `.agents/skills` และ `.claude/skills` โดยมี validator ตรวจความสอดคล้อง
- **Storage**: local filesystem + Git; Markdown-first contracts และ JSON configuration
- **Verification**: Node test runner, TypeScript compiler, routing evals, package smoke test และ Playwright เฉพาะ browser-facing changes
- **Compatibility Constraints**:
  - Public CLI, config schema และ stage artifact contracts เปลี่ยนแบบ breaking ไม่ได้หากไม่ขึ้น major version
  - ต้องทำงานข้าม Windows, macOS และ Linux โดยไม่ hardcode path หรือ tool เฉพาะเครื่อง
  - Generated artifacts ต้องสร้างซ้ำได้และไม่เป็น source of truth แทน user-owned plans
  - เพิ่ม dependency หรือ abstraction ใหม่เมื่อมี requirement ปัจจุบันรองรับเท่านั้น

---
- ทุก item ต้องมี acceptance criteria, evidence matrix และ rollback/compatibility note ตามระดับความเสี่ยง
- Behavior changes ใช้ TDD; documentation-only changes ใช้ structural/link/contract checks
- Status CLI และ MCP อ่าน state จาก Markdown/JSON contracts เดิม ไม่สร้างฐานข้อมูลชุดที่สอง
- ไม่เพิ่ม core skill, dependency หรือ hosted service โดยไม่มี current requirement และ trade-off record

---

## 3. Technology Stack & Tooling

- Runtime: Node.js (>=18.17)
- ภาษา: TypeScript
- Verified/Dev commands:
  - build: `ยังไม่กำหนด`
  - test: `npm --prefix packages/create-nexus-devflow test && npm run test:overview && npm run test:sandbox && npm run test:run-state && npm run test:tooling`
  - check: `npm run typecheck && tsx scripts/check-devflow.ts`
  - check:static: `tsx scripts/validate-framework.ts`

## 4. Source-of-Truth Constraints & Scope Gaps

- ระบบสมาชิก, billing, cloud sync หรือ hosted SaaS
- การเขียนหรือดูแล web dashboard / webview application UI ใน core package (ให้เครื่องมือภายนอกหรือ AI chat ใช้ CLI/MCP JSON แทน)
- การเพิ่ม core skill ใหม่โดยไม่มีหลักฐานว่าความสามารถเดิมรองรับไม่ได้
- การผูก workflow หลักกับ AI vendor หรือ IDE รายเดียว

---

## 5. Upcoming Build Queue

- [x] 1. **Upstream AI Blueprint Synchronization & Zero-Regression Fusion** - ผสาน `explore`, proportional engineering, adapter switching และ CI pre-push hook โดยรักษาสถาปัตยกรรม DevFlow (Ref: DISC-20260929-001)
- [x] 111. **(Deprecated & Removed) Code-Modernization Recommended Third-Party Skill & Master Orchestrator** - ถอดระบบ `--recommended`, `compound-knowledge` wrapper synthesis และ `getCodeModernizationMasterSkill` ออกจาก Core CLI ในการเก็บกวาด v3.0 (Ref: DISC-20261027-001)
- [x] 112. **(Deprecated & Removed) In-IDE Interactive Choice & Predictive Follow-Up Gate** - ถอด modal บังคับเพื่อคืน workflow สนทนาปกติ (Ref: DISC-20261030-001, Task 113)
- [x] 114. **Upstream AI Blueprint Selective Sync (v1.11.0–v1.16.1)** - ผสาน upstream แบบเลือกเฉพาะส่วนและ harden Git/package workflow (Ref: DISC-20261117-001)
- [x] 114a. **(Skateboard) Command Rename & Git/Pack Hardening** - ปรับชื่อ skill, ย้าย state helper, กัน `git status` buffer overflow และแพ็กเฉพาะ tracked template files
- [x] 114b. **(Skateboard) Context Trimming & Link Validation** - แยก references ตามใช้จริงและเพิ่ม cross-skill link validator
- [x] 114c. **(Tracer Bullet) Spec Check Gate & Evidence Menu** - เพิ่ม `--check`, `when-testable` proof และ step review menu
- [x] 114d. **(Tracer Bullet) Parallel Worktree Recovery** - รองรับ task-isolated worktree และ recovery เมื่อ base branch เดินหน้า
- [x] 115. **Skill Audit, Consolidation & Anti-Bloat Architecture (Option B+)** - ลด Core Skills จาก 33 เหลือ 15 Core Skills, ถอดตัวซ้ำซ้อน และลด ceremony (Ref: DISC-20261117-002)
- [x] 115a. **(Skateboard) Hygiene, Anti-Bloat & Contract Cleanup** - ลด help ceremony, ทำ activity tracking เป็น best-effort และล้าง hardcoded paths
- [x] 115b. **(Skateboard) Retire Obsolete, Stub & Maintainer Skills** - ย้ายความสามารถเฉพาะทางออกเป็น opt-in และถอด skills ที่ซ้ำซ้อน
- [x] 115c. **(Journey) Consolidate Core Skills & Adaptive Feature/Debug** - รวม command families และเพิ่ม adaptive clarification / 2-track debugging
- [x] 115d. **(Tracer Bullet) Validators, Roles, Docs & Review Closure** - ให้ independent review ยืนยันและปิด P2 findings ที่แก้แล้ว (`T-001`, `Q-001`, `Q-002`), ตรวจ adapter/docs sync แล้วจึง archive และ merge
- [x] 116. **(Deprecated & Removed) Consolidation Release Baseline & Migration Contract** - ถอดออกเนื่องจากขอบเขต v2 → v3 migration และ installer matrix ถูกรวมเข้ากับ Feature 131d แล้ว และเกณฑ์เตรียม release ถูกรวมไว้ที่ Feature 125
- [x] 119. **(Skateboard) Planning & Overview Integrity Gate** - ตรวจ placeholder/stale/mismatched plans ก่อนสร้าง overview, ให้ข้อความแก้ไขที่ทำตามได้ และเพิ่ม regression tests สำหรับ source hash กับ generated-state boundaries
- [x] 130. **(Tracer Bullet) Multi-Chat Safe Isolation & Aggregated Status** - แยก per-run activity state (`devflow/.state/runs/{run-id}.json`), เพิ่ม `evaluateWorktreeGuard` และ cross-worktree `reserveNextRunningId`, รวมสถานะ + handoff summary ข้าม worktree ใน `status`, และสร้าง formal concurrency proof (`verify:concurrent-isolation`)
- [x] 121. **(Deprecated & Removed) Evidence-First Workflow Dashboard** - ถอดแผนยกระดับ Web Dashboard ตามแนวทาง Lite-first (ถูกแทนที่ด้วย Feature 128)
- [x] 126. **(Tracer Bullet) Opt-in `browseros-neo` Team Skill (E2E Testing & Evidence)** - เพิ่ม custom `extras/skills/browseros-neo/` ต่อยอดจาก `browserclaw` สำหรับทดสอบและแก้ปัญหาแบบ E2E ผ่าน BrowserOS neo MCP, สร้าง test plan + evidence รายเคสใน `devflow/reports/{run-id}/` (ไม่ขึ้น Git) และผูก `name_session` ย้อนดูวิดีโอใน BrowserOS neo ตาม DevFlow ID (Ref: DISC-20261117-003)
- [x] 127. **(Tracer Bullet) Interactive Extras Skills Checkbox Setup** - ถอด Superpower Community Skills ออกจาก Step `[3/3]` ของ `install`/`update` และแทนที่ด้วย zero-dep checkbox เลือกติดตั้ง/อัปเดต `extras/skills/` จาก local bundle (Ref: DISC-20261118-001)
- [x] 128. **(Skateboard) Remove Web Dashboard, Studio UI & MCP Studio Tool (Option 2)** - ถอด `dashboard`/`ui`/`studio` CLI, HTTP server, `studio-view-renderer.ts` (~102 KB), `dashboard-*.ts`, `webview-studio.ts`, orphan modules (`command-catalog.ts`, `version-check.ts`, `workflow-state.ts`) และ MCP tool `devflow_get_studio_html` เพื่อลดขนาดแพ็กเกจ ~26% โดยคง Core Workflow, `status`, `run-state` และ `report:html` ไว้ครบ
- [x] 131. **DevFlow v3 Autonomous Subagent & `pstack` Rework** - ปรับ workflow เป็น Coordinator + Isolated Subagents, ตัด human gates ระหว่างทางเหลือ Final Evidence Packet Gate (Option A), และ reuse `pstack` แบบไม่แก้ไขต้นทาง (Ref: DISC-20261126-001, ADR-001)
- [x] 131a. **(Skateboard) v3 Config Policy, Contract & Autonomous Core Loop** - เพิ่ม `execution` (`engine`, `tier`, `autoCommitFeatureBranch`) และ `delivery.gate` ใน `project-config.ts`, อัปเดต `agent-bundle.manifest.json` / `validate-framework.ts`, และปลดล็อก human pauses ระหว่างทางบน feature branch
- [x] 131b. **(Tracer Bullet) `devflow-mode`, `devflow-help`, Playbooks & `pstack` Adapter** - สร้าง `devflow-mode` (แทน `autopilot`), `devflow-help` (รวม/แทน guide, status และ doctor ของ `devflow`), Core `playbooks/` (`feature`, `bug-fix`, `refactor`, `discovery`, `autonomous-queue`), ตัวตรวจ `extends:` anchor, และ sync `.agents/` ↔ `.claude/`
- [x] 131c. **(Tracer Bullet) Evidence-First Verification & `verify` Bootstrap** - ให้ `/onboard` สร้าง/ตรวจ `.agents/skills/verify/`, ยกระดับ `/check` และ `/audit` เป็น Verifier Swarm + Prove-by-Run (`interrogate` / `verify-layers`) ที่บันทึกหลักฐานถาวรใน `devflow/reports/{run-id}/`
- [x] 131d. **(Journey) Multi-IDE E2E Proof, Installer Matrix & v3 Migration** - อัปเดต template/installer ของ `create-nexus-devflow`, routing evals ไทย/อังกฤษ, คู่มือ migration v2 → v3 และรัน full test/package suite
- [x] 132. **(Tracer Bullet) Seamless `pstack` Detection, Playbook Namespace Isolation & Coordinator Precedence** - ขยายการตรวจจับ path จริงของ `pstack` (plugin caches, `open-pstack`, `.agents/plugins/pstack`, in-session skills), แยก namespace ของ custom playbooks (`devflow/playbooks/` + กรอง `poteto-mode` ใน `.agents/playbooks/`), กำกับ H2 headings + adapter sync ของ `verify` ใน `/onboard`, และระบุหลัก Coordinator เดียวคู่กับ `session hook: off`
- [x] 125. **Production Release Readiness** - ตรวจ security hygiene, package contents, semantic version, release notes, rollback steps และ full quality matrix ก่อน publish (การ publish/push ต้องได้รับอนุญาตแยกต่างหาก)
- [ ] 133. **Deterministic CLI Validation & Helpers for Markdown Rules (Wave 1)** - แปลงกฎที่ยังอยู่ใน `.md` ของ `overview`, `complete` และ `publish-devflow` เป็นคำสั่ง CLI/script แบบ deterministic โดยคง byte parity ของ hash/artifact และผ่าน full verification gate
- [x] 133a. **(Tracer Bullet) `overview stamp` & `overview check` CLI** - ยกการ normalize checkbox, คำนวณ `devflow:source-hash` (`project-overview.md`) และตรวจเพดาน 20,000 bytes จาก `overview-integrity.ts` มาเป็นคำสั่ง CLI ของ `create-nexus-devflow` พร้อมอัปเดต `overview/SKILL.md` (sync `.agents` ↔ `.claude`) และ unit tests
- [x] 133b. **(Tracer Bullet) `complete prepare` / `archive` Deterministic Helper** - แปลง inline `node -e` และขั้นตอนคำนวณ `sourceTree`, `lstat` `absentOptional`, `specBytes`/`specSha256` และ `<!-- devflow:completion ... -->` annotation จาก `completion-archive.md` เป็นคำสั่ง CLI ของ `create-nexus-devflow` พร้อม regression tests เทียบผลลัพธ์ตรงทุก byte และอัปเดต `complete/SKILL.md` + `completion-archive.md`
- [ ] 133c. **(Skateboard) `scripts/tag-release.ts` Pre-flight Safety Guards** - เพิ่ม pre-flight guards ใน `scripts/tag-release.ts` (clean `git status`, active branch `main`, zero active specs ใน `devflow/context/*/`, non-placeholder `CHANGELOG.md`, `AI_HANDOFF.md` `§2 Active Lock` ว่าง และเรียก `check:release` + `npm run check`) พร้อม unit tests และ sync `publish-devflow/SKILL.md`

## 6. Shipped Capabilities Snapshot

- **Feature**: (Tracer Bullet) `complete prepare` / `archive` Deterministic Helper
- **Feature**: (Tracer Bullet) `overview stamp` & `overview check` CLI
- **Feature**: (Tracer Bullet) Seamless `pstack` Detection, Playbook Namespace Isolation & Coordinator Precedence
- **Feature**: Production Release Readiness (`3.0.0`)
- **Feature**: (Skateboard) Planning & Overview Integrity Gate
- **Feature**: (Journey) Multi-IDE E2E Proof, Installer Matrix & v3 Migration
- **Feature**: (Tracer Bullet) Evidence-First Verification & `verify` Bootstrap
- **Feature**: (Tracer Bullet) `devflow-mode`, `devflow-help`, Playbooks & `pstack` Adapter

## 7. Ideas & Backlog Pulse

- รวมไอเดียทั้งหมด: 0
- ไอเดียค้างอยู่: 0

## 8. Data Sources Read by Compiler

- โฟลเดอร์หลัก: assets, benchmarks, devflow, docs, e2e, evals, extras, formal, packages, reference, scripts, test-results
- สภาพทั่วไป: ข้อมูลจริงถูกรูทผ่านไฟล์ใน `devflow/` และสคริปต์ช่วยอัปเดต

## 9. Verified Developer Commands

- `npm run check`
- `npm run check:static`
- `npm run test`
- `npm run test:package`
- `npm run overview -- --write`
