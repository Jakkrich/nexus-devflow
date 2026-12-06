# ADR-001: DevFlow v3 Subagent-First & `pstack`-Integrated Architecture

- **Status**: `Accepted` *(Historical — `pstack` coupling & `execution.engine` subsequently removed; see `CHANGELOG.md:69` and the 2026-11-27 "Remove starter-kit/engine coupling" entry in `AI_HANDOFF.md` §6)*
- **Date**: 2026-11-26

> **หมายเหตุอัปเดต (Historical Note):** ส่วนที่ผูกกับ `pstack` และคีย์ `execution.engine` ใน ADR ฉบับนี้ถูกถอดออกแล้วในรุ่น v3 แบบสแตนด์อโลน (อ้างอิง `CHANGELOG.md:69` และบันทึก §6 ของ `AI_HANDOFF.md` หัวข้อ "Remove starter-kit/engine coupling") ปัจจุบันเรียก `/devflow-mode` หรือ `$devflow-mode` ได้โดยตรงหลังติดตั้ง DevFlow โดยไม่ต้องพึ่ง `pstack` รายละเอียดด้านล่างคงไว้เพื่อเก็บบันทึกประวัติการตัดสินใจเดิม
- **Context**:
  Nexus-DevFlow v2 (`v2.21.0`) ยังมี human gate กระจายอยู่หลายจุดระหว่างทาง (`/feature` รออนุมัติ spec, `/implement` รออนุมัติ step หรือ immutable review checkpoint แม้ตั้ง `review.independentExecution: "automatic"`, และค่าเริ่มต้นใน `devflow/config.json` ตั้ง `qualityGates.regular.check` และ `audit` เป็น `"manual"`) ทำให้ AI ยุคปัจจุบันที่รองรับ isolated subagents และ worktree ไม่สามารถทำงานแบบ end-to-end แล้วนำหลักฐานจริงกลับมาให้มนุษย์ตัดสินใจทีเดียวได้ ขณะเดียวกันปลั๊กอิน `pstack` มีรูปแบบ `poteto-mode`, `poteto-help`, composable `playbooks/`, `arena`, `interrogate`, `swarm`, `create-verification-skill` และ cross-runtime tool mappings ที่แข็งแรงอยู่แล้ว
- **Decision**:
  ปรับสถาปัตยกรรม Nexus-DevFlow v3 ไปสู่รูปแบบ **Coordinator + Isolated Subagent Pipeline** โดยยึดหลัก 5 ข้อ:
  1. **Single-Writer 3-Pillars State**: คง `devflow/build-plan.md`, `devflow/context/{xxx-slug}/`, `devflow/reports/{run-id}/` และ `devflow/history/` ไว้เป็นความจำระยะยาว แต่ให้ **Coordinator (Main Chat)** เป็นผู้เขียนไฟล์สถานะเพียงผู้เดียว (`Single-Writer`) และให้ writer subagents ทำงานใน isolated git worktree/branch เสมอ
  2. **Autonomous Reversible Execution + Option A Final Human Gate**: ตัด human approval pauses ระหว่างทางออกทั้งหมดสำหรับงานที่ย้อนกลับได้บน feature branch (spec, local branch commits, repair loops) และรวมจุดตัดสินใจของมนุษย์ไว้ที่ **Final Delivery Gate (Option A)** หลังผ่าน Verifier Swarm พร้อม Evidence Packet บน `feature/{xxx-slug}` แล้วเท่านั้น
  3. **UX Layer แบบ `devflow-mode` + `devflow-help` + Composable `playbooks/`**: ให้ **`devflow-mode`** แทนที่ `autopilot` (เป็น entry/routing layer และ playbook runner หลัก) และให้ **`devflow-help`** รวม/แทนที่บทบาท guide, status และ doctor ของ `devflow` เดิม (พร้อม state-aware prompt builder) เพื่อไม่ให้จำนวน Core Skills เพิ่มขึ้นและไม่ซ้ำซ้อน พร้อมชุด `playbooks/` ที่แยกขั้นตอนตามลักษณะงาน (`feature`, `bug-fix`, `refactor`, `discovery`, `autonomous-queue`) และรองรับ project extension (`extends:` + anchor validation)
  4. **Reuse `pstack` โดยไม่แก้ไข `pstack` (`execution.engine: "auto"`)** *(ถอดแล้ว — คีย์ `execution.engine` ไม่มีอยู่ในรุ่นสแตนด์อโลนปัจจุบัน)*: ใช้ `pstack` เป็น execution engine อัตโนมัติเมื่อตรวจพบ (`arena`, `interrogate`, `swarm`, `create-verification-skill`, `deslop`, `no-comments` และ platform tool mappings) และมี graceful fallback สำหรับสภาพแวดล้อมหรือ IDE ที่ไม่มี `pstack` หรือไม่รองรับ parallel subagents
  5. **Evidence-First Verification**: บังคับพิสูจน์ผลลัพธ์จริงผ่าน 3 ชั้น (`verify-layers` + project-local `verify` driver skill + adversarial `interrogate` แบบ Prove-by-Run) และเก็บหลักฐานถาวรใน `devflow/reports/{run-id}/`

- **Alternatives Considered**:
  - *Option 1 (Conservative — Auto-gates inside current 4-stage)*: แก้แค่ค่า config และตัด pause ใน `/feature` กับ `/implement` โดยไม่มี `devflow-mode`, `playbooks/`, หรือ `interrogate`/`arena`
    - *Pros*: กระทบ `project-config.ts`, `project-status-engine.ts`, `agent-bundle.manifest.json` น้อยที่สุด
    - *Cons*: ยังขาดการแยกคนเขียน/คนพิสูจน์แบบเต็มรูป, ขาด adversarial prove-by-run, และ UX ยังต้องจำคำสั่ง 15 core skills เอง
  - *Option 3 (Radical — Replace DevFlow with pure `pstack` playbooks)*: ถอด core workflow, `spec.md`, `history/`, CLI/MCP status ออกหมด
    - *Pros*: เบาที่สุดและลดโค้ดบำรุงรักษา
    - *Cons*: สูญเสียจุดขายหลักของ Nexus-DevFlow (3-Pillars, Git-tracked history, multi-IDE installer/status)

- **Consequences**:
  - *Positive*:
    - ลด friction ของมนุษย์เหลือเฉพาะ product ambiguity และ Final Delivery Gate (Option A)
    - ได้ความน่าเชื่อถือสูงขึ้นจาก Independent Driver Verification + Prove-by-Run (`interrogate`) แทน self-report
    - ไม่ต้อง maintain โค้ด subagent orchestration และ IDE tool mapping ซ้ำกับ `pstack`
    - ยังรองรับทุก adapter (`.agents/`, `.claude/` ครอบคลุม Antigravity, Claude Code, Codex, Copilot, OpenCode) ผ่าน capability detection + fallback
  - *Trade-offs / Risks*:
    - ใช้ token และเวลาต่อฟีเจอร์มากขึ้นเมื่อเปิด Verifier Swarm / `interrogate` เต็มรูปแบบ (ต้องใช้ execution tiers ตามความเสี่ยงของงาน)
    - หากเลือกโหมดพึ่งพา `pstack` การอัปเดต anchor text ใน playbook ต้นทางของ `pstack` อาจทำให้ extension ที่ใช้ `extends:` drift ได้ (ต้องมี validator ตรวจแบบ `check-playbooks.mjs`)
    - การเพิ่ม `devflow-mode` / `devflow-help` หรือปรับ `config.json` defaults กระทบ `agent-bundle.manifest.json`, `scripts/validate-framework.ts`, `scripts/check-skill-budgets.mjs` และ `packages/create-nexus-devflow/lib/project-config.ts` จึงต้องแบ่งเป็น slices และคง backward compatibility หรือ bump major version (v3.0.0) ให้ชัดเจน
