import type { DocPage } from '../build-docs-site.js';

export const CLI_PAGES: DocPage[] = [
  // 1. CLI Overview
  {
    slug: 'cli',
    category: 'CLI',
    title: 'CLI Overview (ภาพรวมเครื่องมือ CLI)',
    lead: 'ชุดคำสั่ง Terminal CLI ทั้งหมดของ Nexus-DevFlow สำหรับติดตั้ง อัปเดต ตรวจสถานะ จัดการไอเดีย/ข้อค้นพบ ตรวจสอบ Gate และรัน MCP Server โดยใช้เวลา 0ms',
    pills: ['CLI', 'Overview', 'Terminal', 'ZeroLatency', 'Commands', 'v3.1.0'],
    sections: [
      {
        id: 'overview',
        title: 'ภาพรวมคำสั่ง CLI ทั้งหมด',
        contentHtml: `
          <p>Nexus-DevFlow มี CLI ในตัวที่เรียกใช้งานได้ผ่าน <code>npx nexus-devflow</code> (หรือ <code>npx @jakkrichm/create-nexus-devflow</code> และ <code>pnpm dlx nexus-devflow</code>):</p>
          <table>
            <thead><tr><th>กลุ่มคำสั่ง</th><th>คำสั่ง CLI</th><th>หน้าที่หลัก</th></tr></thead>
            <tbody>
              <tr><td><strong>Setup &amp; Lifecycle</strong></td><td><code>install</code> (ค่าเริ่มต้น), <code>update</code>, <code>uninstall</code> / <code>eject</code></td><td>ติดตั้ง อัปเดตแบบไม่ทับงานผู้ใช้ และถอด DevFlow ออกจากโปรเจกต์</td></tr>
              <tr><td><strong>Observability</strong></td><td><code>status</code>, <code>doctor</code>, <code>archive</code></td><td>ดูสถานะโปรเจกต์/Multi-Run ตรวจสุขภาพไฟล์ และสรุปประวัติ Archive</td></tr>
              <tr><td><strong>Backlog &amp; Ledger</strong></td><td><code>idea</code> / <code>ideas</code>, <code>findings</code></td><td>บันทึกและจัดการรายการใน <code>devflow/ideas.md</code> และ <code>findings.md</code></td></tr>
              <tr><td><strong>Quality &amp; Integrity Gates</strong></td><td><code>check-gate</code>, <code>verify-layers</code>, <code>evidence</code>, <code>overview</code>, <code>complete</code>, <code>hook</code></td><td>ตรวจ CI Gate, 3-layer code check, Evidence Packet ต่อ commit, stamp/check overview, complete archive และ Git hooks</td></tr>
              <tr><td><strong>Extensions &amp; Agent Bridge</strong></td><td><code>skill</code> / <code>skills</code>, <code>mcp</code></td><td>จัดการ Opt-in Extras/3rd-party skills และเปิด MCP JSON-RPC stdio server</td></tr>
            </tbody>
          </table>
          <p>ดูคำสั่งและแฟล็กครบทุกตัวได้ที่ <a href="./commands/">CLI Commands Reference</a> และรายละเอียด MCP Server ได้ที่ <a href="./mcp/">MCP Server &amp; Tools</a></p>
        `
      },
      {
        id: 'common-options',
        title: 'Common Options และ Flags ที่รองรับ',
        contentHtml: `
          <table>
            <thead><tr><th>Flag</th><th>ความหมาย</th><th>ตัวอย่างการใช้งาน</th></tr></thead>
            <tbody>
              <tr><td><code>--adapter &lt;name&gt;</code></td><td>ระบุ AI Adapter (<code>codex</code>, <code>antigravity</code>, <code>claude</code>, <code>copilot</code>, <code>opencode</code>, <code>grok</code>, <code>cursor</code> alias, <code>both</code>, <code>all</code>)</td><td><code>npx nexus-devflow --adapter all</code></td></tr>
              <tr><td><code>--role &lt;role&gt;</code></td><td>เลือก Workspace Profile (<code>full</code>, <code>dev</code>, <code>sa</code>)</td><td><code>npx nexus-devflow --role dev</code></td></tr>
              <tr><td><code>--dry-run</code></td><td>จำลองผลลัพธ์ก่อนเขียนไฟล์จริง (install, update, uninstall, overview, complete, verify-layers)</td><td><code>npx nexus-devflow update --dry-run</code></td></tr>
              <tr><td><code>-y, --yes</code></td><td>ตอบรับอัตโนมัติ (Non-interactive mode)</td><td><code>npx nexus-devflow -y</code></td></tr>
              <tr><td><code>-f, --force</code></td><td>เขียนทับไฟล์ที่มี conflict หรือบังคับถอดถอน</td><td><code>npx nexus-devflow update --force</code></td></tr>
              <tr><td><code>-t, --target &lt;dir&gt;</code></td><td>ระบุโฟลเดอร์โปรเจกต์เป้าหมาย</td><td><code>npx nexus-devflow status -t ./my-app</code></td></tr>
              <tr><td><code>--json</code></td><td>ส่งออกผลลัพธ์เป็น JSON สำหรับสคริปต์และ CI/CD</td><td><code>npx nexus-devflow status --json</code></td></tr>
              <tr><td><code>-v, --version</code> / <code>-h, --help</code></td><td>แสดงเลขเวอร์ชันหรือหน้าต่างช่วยเหลือทั้งหมด</td><td><code>npx nexus-devflow --help</code></td></tr>
            </tbody>
          </table>
        `
      }
    ]
  },

  // 2. CLI Commands Reference (All CLI commands & subcommands)
  {
    slug: 'cli/commands',
    category: 'CLI',
    title: 'CLI Commands Reference (คู่มือคำสั่ง CLI ครบทุกคำสั่ง)',
    lead: 'อ้างอิงทุกคำสั่งย่อยและแฟล็กเฉพาะทางใน create-nexus-devflow ตั้งแต่ doctor, idea, findings, check-gate, verify-layers, evidence, overview, complete, hook, skill จนถึง archive',
    pills: ['CLI', 'Commands', 'Doctor', 'VerifyLayers', 'Overview', 'Complete', 'Hook', 'Skill'],
    sections: [
      {
        id: 'setup-and-health',
        title: '1. Setup, Update, Uninstall และ Doctor',
        contentHtml: `
          <table>
            <thead><tr><th>คำสั่ง</th><th>Subcommands / Options</th><th>คำอธิบาย</th></tr></thead>
            <tbody>
              <tr>
                <td><code>install</code> (default)</td>
                <td><code>[target-dir] [--adapter] [--role] [-y] [--dry-run]</code></td>
                <td>ติดตั้ง DevFlow overlay (Core Skills + <code>AI_HANDOFF.md</code> + <code>devflow/</code> templates + interactive Extras)</td>
              </tr>
              <tr>
                <td><code>update</code></td>
                <td><code>[target-dir] [--dry-run] [-y] [-f] [--adapter]</code></td>
                <td>อัปเดต managed framework files โดยคงแผนงาน ผู้ใช้ที่ปรับแต่งเอง และ <code>AI_HANDOFF.md</code> ไว้ครบถ้วน</td>
              </tr>
              <tr>
                <td><code>uninstall</code> / <code>eject</code></td>
                <td><code>[target-dir] [--keep-history] [--dry-run] [-y] [-f]</code></td>
                <td>ถอดไฟล์ DevFlow และ adapters ออกสะอาดหมดจด (เลือกเก็บ <code>devflow/history/</code> ได้ด้วย <code>--keep-history</code>; คง <code>AI_HANDOFF.md</code> ไว้เสมอ)</td>
              </tr>
              <tr>
                <td><code>doctor</code></td>
                <td><code>[target-dir] [--fix] [--json]</code></td>
                <td>ตรวจสุขภาพ workspace, adapters, <code>AI_HANDOFF.md</code>, overview integrity (&lt; 20KB) และซ่อมไฟล์ที่ขาดด้วย <code>--fix</code></td>
              </tr>
            </tbody>
          </table>
          <pre><code>npx nexus-devflow doctor --json
npx nexus-devflow doctor --fix
npx nexus-devflow uninstall --keep-history --dry-run</code></pre>
        `
      },
      {
        id: 'backlog-and-findings',
        title: '2. Idea Inbox, Findings Ledger และ Archive',
        contentHtml: `
          <table>
            <thead><tr><th>คำสั่ง</th><th>Subcommands / Options</th><th>คำอธิบาย</th></tr></thead>
            <tbody>
              <tr>
                <td><code>idea</code> / <code>ideas</code></td>
                <td><code>add "&lt;text&gt;" [--title "&lt;title&gt;"]</code>, <code>list</code>, <code>[--json]</code></td>
                <td>เพิ่มไอเดียใหม่ลง <code>devflow/ideas.md</code> หรือดูรายการไอเดียทั้งหมดผ่าน Terminal</td>
              </tr>
              <tr>
                <td><code>findings</code></td>
                <td><code>list [--blockers]</code>, <code>add "&lt;title&gt;" [-s P0..P3] [--location &lt;path&gt;]</code>, <code>resolve &lt;ID&gt; [--status closed|accepted|invalid|fixed|open]</code>, <code>[--json]</code></td>
                <td>จัดการสมุดบัญชีข้อค้นพบใน <code>findings.md</code> และกรองดูเฉพาะ Blocker (P0/P1)</td>
              </tr>
              <tr>
                <td><code>archive</code></td>
                <td><code>list</code>, <code>stats</code> / <code>--stats</code>, <code>[--json]</code></td>
                <td>แสดงรายการและสถิติงานที่ส่งมอบแล้วใน <code>devflow/history/</code></td>
              </tr>
            </tbody>
          </table>
          <pre><code>npx nexus-devflow idea add "เพิ่ม cache layer" --title "Cache Layer"
npx nexus-devflow findings --blockers --json
npx nexus-devflow findings resolve F-01 --status closed
npx nexus-devflow archive stats</code></pre>
        `
      },
      {
        id: 'deterministic-gates',
        title: '3. Quality Gates, 3-Layer Verification, Overview &amp; Complete (v3.1.0)',
        contentHtml: `
          <table>
            <thead><tr><th>คำสั่ง</th><th>Subcommands / Options</th><th>คำอธิบาย</th></tr></thead>
            <tbody>
              <tr>
                <td><code>check-gate</code></td>
                <td><code>[--strict] [--json]</code></td>
                <td>ประเมิน Quality Gate สำหรับ CI/CD (exit 0/1); โหมด <code>--strict</code> จะบล็อกงานที่ยังไม่ผ่าน <code>/check</code></td>
              </tr>
              <tr>
                <td><code>verify-layers</code></td>
                <td><code>[target-dir] [--dry-run] [--json]</code></td>
                <td>ตรวจ 3 ชั้นแบบ fail-fast ตามภาษาไฟล์ที่แก้: Layer 1 Lint/Typecheck ➔ Layer 2 Tests ➔ Layer 3 TLA+/Lean formal check</td>
              </tr>
              <tr>
                <td><code>evidence</code></td>
                <td><code>record|reuse [dir]</code>, <code>[--command &lt;cmd&gt;] [--outcome pass|fail|incomplete] [--criteria &lt;list&gt;] [--artifact &lt;path&gt;] [--run-id &lt;id&gt;] [--json]</code></td>
                <td>บันทึก/ตรวจ <strong>Evidence Packet เดียวต่อ commit</strong> ที่ <code>devflow/reports/{run-id}/evidence.json</code> ให้ <code>/check</code> และ <code>/complete</code> ใช้ผลซ้ำเมื่อ commit, คำสั่ง, เกณฑ์ และไฟล์หลักฐานตรงกัน (<code>reuse</code> exit 0 = ใช้ซ้ำได้)</td>
              </tr>
              <tr>
                <td><code>evidence</code></td>
                <td><code>record|reuse</code> <code>[--command &lt;cmd&gt;] [--outcome] [--criteria] [--artifact] [--run-id]</code></td>
                <td>Evidence Packet เดียวต่อ commit: บันทึกผลตรวจแล้วให้ขั้นถัดไปใช้ซ้ำเมื่อ commit/คำสั่ง/เกณฑ์/ไฟล์หลักฐานตรงกัน</td>
              </tr>
              <tr>
                <td><code>overview</code></td>
                <td><code>stamp [--dry-run] [--json]</code>, <code>check [--json]</code></td>
                <td>คำนวณ <code>devflow:source-hash</code> แบบ normalize checkbox และตรวจเพดาน <code>&lt; 20,000</code> bytes ของ <code>project-overview.md</code></td>
              </tr>
              <tr>
                <td><code>complete</code></td>
                <td><code>prepare [id] [--base-ref &lt;ref&gt;] [--allow-default-branch] [--json]</code>, <code>archive [id] [--try-guide-file &lt;path&gt;] [--dry-run] [--json]</code></td>
                <td>เตรียม metadata (<code>sourceTree</code>, <code>absentOptional</code>, <code>specBytes</code>, <code>specSha256</code>) ตรวจ gate และเขียน Archive แบบ exclusive (<code>wx</code>)</td>
              </tr>
              <tr>
                <td><code>hook</code> / <code>hooks</code></td>
                <td><code>install [pre-commit|pre-push] [--strict]</code>, <code>uninstall</code>, <code>[--json]</code></td>
                <td>ติดตั้งหรือถอด Git gatekeeper hooks เพื่อป้องกันโค้ดไม่ผ่านเกณฑ์ถูก commit/push</td>
              </tr>
            </tbody>
          </table>
          <pre><code>npx nexus-devflow check-gate --strict --json
npx nexus-devflow verify-layers --json
npx nexus-devflow evidence record --run-id 133b --command "npm run check && npm test" --criteria AC-1,AC-2 --artifact devflow/reports/133b/verify-layers.json --json
npx nexus-devflow evidence reuse --run-id 133b --command "npm run check && npm test" --json
npx nexus-devflow overview stamp --json
npx nexus-devflow overview check --json
npx nexus-devflow complete prepare 133b --json
npx nexus-devflow complete archive 133b --dry-run --json
npx nexus-devflow hook install pre-push --strict
npx nexus-devflow hook uninstall</code></pre>
        `
      },
      {
        id: 'skills-management',
        title: '4. Skill Management (skill / skills)',
        contentHtml: `
          <p>จัดการทักษะ Core, Opt-in Extra (<code>browseros-neo</code>) และ Local Skills ข้ามทุก Adapter:</p>
          <pre><code># แสดงรายการสกิลที่ติดตั้งและสถานะการซิงค์
npx nexus-devflow skill list

# ติดตั้ง / ถอด Opt-in Extra skill จากแพ็กเกจ (offline-safe)
npx nexus-devflow skill add browseros-neo
npx nexus-devflow skill remove browseros-neo

# ซิงค์สกิลระหว่าง .agents/skills/ &lt;-&gt; .claude/skills/
npx nexus-devflow skill sync</code></pre>
        `
      }
    ]
  },

  // 3. Status CLI
  {
    slug: 'cli/status',
    category: 'CLI',
    title: 'CLI Status (การตรวจเช็กสถานะผ่าน Terminal)',
    lead: 'เรียกดูสรุปความคืบหน้าของ Build Plan, งานที่กำลังดำเนินการใน Task Context, Multi-Run Worktrees และสถานะ Git ผ่าน Terminal โดยใช้เวลา 0ms',
    pills: ['CLI', 'Status', 'Terminal', 'GitState', 'Progress', 'ZeroTokenOverhead', 'MultiRun'],
    sections: [
      {
        id: 'status-command',
        title: 'การเรียกใช้งานคำสั่ง Status',
        contentHtml: `
          <p>รันคำสั่งตรวจสอบสถานะผ่าน Terminal:</p>
          <pre><code>npx nexus-devflow status</code></pre>
          <p>ผลลัพธ์จะแสดงตารางสรุปที่อ่านง่าย ประกอบด้วย:</p>
          <ul>
            <li><strong>Build Plan Progress</strong>: ความคืบหน้าของฟีเจอร์ทั้งหมด (เช่น 4 / 10 Completed - 40%)</li>
            <li><strong>Active Task &amp; Multi-Run Worktrees</strong>: ฟีเจอร์ที่กำลังทำอยู่, รหัสงาน, สถานะขั้นตอน และ Active Runs ที่กระจายอยู่ใน Linked Worktrees</li>
            <li><strong>Findings &amp; Review Gate</strong>: ตัวบล็อก P0/P1 และสถานะ Review Receipt</li>
            <li><strong>Git Branch &amp; Working Tree</strong>: Branch ปัจจุบันและสถานะการเปลี่ยนแปลงที่ยังไม่ได้ Commit</li>
          </ul>
        `
      },
      {
        id: 'json-output',
        title: 'การส่งออกสถานะแบบ JSON สำหรับ Scripting',
        contentHtml: `
          <p>สามารถส่งออกข้อมูลเป็น JSON เพื่อนำไปเขียนสคริปต์หรือเชื่อมต่อกับเครื่องมือภายนอกได้:</p>
          <pre><code>npx nexus-devflow status --json</code></pre>
        `
      }
    ]
  },

  // 4. MCP Server & Tools
  {
    slug: 'cli/mcp',
    category: 'CLI',
    title: 'MCP Server & Tools (การเชื่อมต่อ AI Agent ผ่าน MCP)',
    lead: 'รัน Model Context Protocol (MCP) JSON-RPC stdio server ในเครื่องเพื่อให้ AI IDE อ่านสถานะ เอกสารบริบท และจัดการ Findings/Gates ได้โดยตรง',
    pills: ['CLI', 'MCP', 'JSON-RPC', 'Stdio', 'Tools', 'Resources', 'Integration'],
    sections: [
      {
        id: 'start-mcp',
        title: 'การเปิดใช้งาน MCP Server',
        contentHtml: `
          <p>สตาร์ทเซิร์ฟเวอร์ MCP แบบ stdio JSON-RPC โดยไม่เปิดพอร์ตเครือข่าย:</p>
          <pre><code>npx nexus-devflow mcp [target-dir]</code></pre>
          <p>ตัวอย่างการตั้งค่าใน MCP Client Configuration:</p>
          <pre><code>{
  "mcpServers": {
    "nexus-devflow": {
      "command": "npx",
      "args": ["-y", "nexus-devflow", "mcp", "."]
    }
  }
}</code></pre>
        `
      },
      {
        id: 'mcp-tools-list',
        title: 'MCP Tools ทั้ง 7 ตัวที่รองรับ',
        contentHtml: `
          <table>
            <thead><tr><th>Tool Name</th><th>หน้าที่</th><th>พารามิเตอร์หลัก</th></tr></thead>
            <tbody>
              <tr><td><code>devflow_get_status</code></td><td>ดึงสถานะโปรเจกต์, Build Plan, Git และตัวบล็อก</td><td>—</td></tr>
              <tr><td><code>devflow_get_active_context</code></td><td>อ่านบริบท Active Run, Stage และ Workspace ปัจจุบัน</td><td>—</td></tr>
              <tr><td><code>devflow_add_idea</code></td><td>บันทึกไอเดียใหม่ลง <code>devflow/ideas.md</code></td><td><code>text</code> (required), <code>title</code></td></tr>
              <tr>
                <td><code>devflow_record_finding</code></td>
                <td>บันทึก Defect/Security Finding ลง <code>findings.md</code></td>
                <td><code>title</code> (required), <code>severity</code> (<code>P0..P3</code>), <code>status</code> (<code>open|unverified</code>), <code>id</code>, <code>location</code></td>
              </tr>
              <tr>
                <td><code>devflow_resolve_finding</code></td>
                <td>อัปเดตสถานะ Finding เดิม</td>
                <td><code>id</code>, <code>status</code> (<code>open|fixed|closed|accepted|invalid</code>)</td>
              </tr>
              <tr><td><code>devflow_evaluate_gate</code></td><td>ประเมิน Quality Gatekeeper (เหมือน <code>check-gate</code>)</td><td><code>strict</code> (boolean)</td></tr>
              <tr>
                <td><code>devflow_get_context</code></td>
                <td>อ่านไฟล์เอกสารบริบทของโปรเจกต์</td>
                <td><code>document</code> (<code>overview|stage|standards|findings|ideas|feature|build-plan|project-plan</code>)</td>
              </tr>
            </tbody>
          </table>
        `
      },
      {
        id: 'mcp-resources-list',
        title: 'MCP Resources ทั้ง 4 รายการ',
        contentHtml: `
          <ul>
            <li><code>devflow://overview</code> — เนื้อหาจาก <code>devflow/context/project-overview.md</code></li>
            <li><code>devflow://current-stage</code> — เนื้อหาจาก <code>devflow/context/current-stage.md</code></li>
            <li><code>devflow://findings</code> — เนื้อหาจาก <code>devflow/context/findings.md</code></li>
            <li><code>devflow://ideas</code> — เนื้อหาจาก <code>devflow/ideas.md</code></li>
          </ul>
        `
      }
    ]
  }
];
