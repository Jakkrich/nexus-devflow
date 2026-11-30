import { test, expect } from "@playwright/test";
import path from "path";
import { pathToFileURL } from "url";

test.describe("Nexus-DevFlow Static Documentation & Landing Website", () => {
  const docsIndexPath = pathToFileURL(path.resolve("./docs/index.html")).href;
  const docsGettingStartedPath = pathToFileURL(path.resolve("./docs/getting-started/index.html")).href;
  const docsIdeaPath = pathToFileURL(path.resolve("./docs/commands/idea/index.html")).href;
  const docsBrowserOsNeoPath = pathToFileURL(path.resolve("./docs/commands/browseros-neo/index.html")).href;
  const docsCliCommandsPath = pathToFileURL(path.resolve("./docs/cli/commands/index.html")).href;
  const docsCliMcpPath = pathToFileURL(path.resolve("./docs/cli/mcp/index.html")).href;
  const docsUpdatesPath = pathToFileURL(path.resolve("./docs/updates/index.html")).href;

  test("1. Landing Page UI: renders Hero, 4-Stage Loop, v3.1.0 Banner, and Command Suite", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto(docsIndexPath);

    await expect(page).toHaveTitle(/Nexus-DevFlow - พัฒนาซอฟต์แวร์ด้วย AI/);

    const heroTitle = page.locator("h1");
    await expect(heroTitle).toContainText("พัฒนาซอฟต์แวร์ด้วย AI");
    await expect(heroTitle).toContainText("ควบคุมได้ทุกขั้นตอน");

    const copyButton = page.locator("[data-copy-command]").first();
    await expect(copyButton).toBeVisible();
    await expect(copyButton).toContainText("npx -y nexus-devflow -y");

    await expect(page.locator("#latest-update-title")).toContainText("3.1.0");

    const codeWindow = page.locator(".code-window");
    await expect(codeWindow).toBeVisible();
    await expect(codeWindow).toContainText("/feature");
    await expect(codeWindow).toContainText("/implement");
    await expect(codeWindow).toContainText("/check");
    await expect(codeWindow).toContainText("/complete");

    const commandsSection = page.locator("#commands");
    await expect(commandsSection).toContainText("/idea");
    await expect(commandsSection).toContainText("browseros-neo");
    await expect(commandsSection).toContainText("npx nexus-devflow");

    const tilter = page.locator("[data-dashboard-tilter]");
    await expect(tilter).toBeVisible();

    const faq = page.locator("#faq details");
    await expect(faq.first()).toBeVisible();
    await expect(faq.first()).toHaveAttribute("open", "");

    expect(errors).toEqual([]);
  });

  test("2. Documentation Pages & QoL: Sidebar Filter, Copy Code, Anchors, and Back-to-Top", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto(docsGettingStartedPath);
    await expect(page).toHaveTitle(/Getting Started.*คู่มือ Nexus-DevFlow/);

    const docsMain = page.locator(".docs-main");
    await expect(docsMain).not.toContainText("สร้างโครงร่างแอปพลิเคชัน");
    await expect(docsMain).toContainText("ติดตั้ง Nexus-DevFlow (Install Nexus-DevFlow)");
    await expect(docsMain).toContainText("โครงสร้างโฟลเดอร์หลังติดตั้ง DevFlow");
    await expect(docsMain).toContainText(".nexus/nexus-devflow.json");
    await expect(docsMain).toContainText("ทำความเข้าใจ AI_HANDOFF.md หลังติดตั้ง");
    await expect(docsMain).toContainText("Active Lock");

    const sidebar = page.locator(".docs-sidebar");
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toContainText("Idea (/idea)");
    await expect(sidebar).toContainText("BrowserOS neo (Opt-in)");
    await expect(sidebar).toContainText("CLI Commands Reference");
    await expect(sidebar).toContainText("MCP Server & Tools");

    // QoL: Sidebar quick filter
    const filterInput = page.locator("[data-sidebar-filter]");
    await expect(filterInput).toBeVisible();
    await filterInput.fill("browseros-neo");
    await expect(sidebar.locator(".docs-nav-link", { hasText: "BrowserOS neo (Opt-in)" })).toBeVisible();
    await expect(sidebar.locator(".docs-nav-link", { hasText: "Getting Started" })).toBeHidden();
    await filterInput.fill("");

    // QoL: Auto copy button on code blocks
    const copyCodeBtn = page.locator(".docs-code-copy").first();
    await expect(copyCodeBtn).toBeVisible();
    await copyCodeBtn.click();
    await expect(copyCodeBtn).toHaveText(/คัดลอกแล้ว|Ctrl\+C/);

    // QoL: Heading anchors injected
    const anchor = page.locator(".docs-anchor").first();
    await expect(anchor).toHaveAttribute("href", /^#/);

    // QoL: Scroll triggers reading progress & back-to-top button
    await page.evaluate(() => window.scrollTo(0, 800));
    const backToTop = page.locator("[data-back-to-top]");
    await expect(backToTop).toBeVisible();

    // Verify newly added pages load cleanly
    await page.goto(docsIdeaPath);
    await expect(page.locator("h1")).toContainText("Idea (/idea)");

    await page.goto(docsBrowserOsNeoPath);
    await expect(page.locator("h1")).toContainText("BrowserOS neo");

    await page.goto(docsCliCommandsPath);
    await expect(page.locator("h1")).toContainText("CLI Commands Reference");
    await expect(page.locator(".docs-main")).toContainText("overview stamp");
    await expect(page.locator(".docs-main")).toContainText("complete archive");

    await page.goto(docsCliMcpPath);
    await expect(page.locator("h1")).toContainText("MCP Server & Tools");
    await expect(page.locator(".docs-main")).toContainText("devflow_evaluate_gate");

    expect(errors).toEqual([]);
  });

  test("3. Offline Instant Search (⌘K / Keyboard Navigation) & Updates Page", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto(docsUpdatesPath);
    await expect(page).toHaveTitle(/อัปเดต & บันทึกการเปลี่ยนแปลง - Nexus-DevFlow/);
    await expect(page.locator("h1")).toContainText("รายการอัปเดตเวอร์ชัน");
    await expect(page.locator("article span").first()).toContainText("v3.1.0");

    // Open search with button or Ctrl+K and test offline index + Enter navigation
    await page.locator("[data-search-open]").click();
    const searchInput = page.locator("[data-search-input]");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("browseros-neo");

    const firstResult = page.locator("[data-search-results] a").first();
    await expect(firstResult).toContainText("BrowserOS neo");
    await expect(firstResult).toHaveClass(/is-selected/);

    await searchInput.press("Enter");
    await expect(page.locator("h1")).toContainText("BrowserOS neo");

    expect(errors).toEqual([]);
  });
});
