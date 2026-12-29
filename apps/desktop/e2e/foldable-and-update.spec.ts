import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { installIpc, lastCall, openDashboard } from "./ipc";

// Honor Magic V5 CSS viewports (DPR ~3.0):
// - Folded cover screen (1060 × 2376 px): ~353 × 792 CSS px
// - Unfolded inner screen portrait (2172 × 2352 px): ~724 × 784 CSS px
// - Unfolded inner screen landscape (2352 × 2172 px): ~784 × 724 CSS px

test("Honor Magic V5 folded and unfolded layouts adapt cleanly without losing state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 353, height: 792 });
  await installIpc(page);
  await openDashboard(page);

  // Folded (~353×792): bottom bar active, 2x2 quick actions, no horizontal overflow.
  const mobileNav = page.getByRole("navigation", { name: "เมนูสำหรับหน้าจอเล็ก", exact: true });
  await expect(mobileNav).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  let axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({
    path: "../../output/playwright/magic-v5-folded-tax.png",
    fullPage: true,
  });

  // Open an income modal while folded, type partial input, then unfold to 724×784:
  // state and typed value must persist seamlessly across the fold transition.
  await mobileNav.getByRole("button", { name: "เพิ่มรายได้" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("ชื่อนายจ้าง").fill("บริษัททดสอบพับจอ");
  await dialog.getByLabel("รายได้ก่อนหัก (บาท)").fill("85,000");

  // Unfold to Honor Magic V5 inner display (724 × 784)
  await page.setViewportSize({ width: 724, height: 784 });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("ชื่อนายจ้าง")).toHaveValue("บริษัททดสอบพับจอ");
  await expect(dialog.getByLabel("รายได้ก่อนหัก (บาท)")).toHaveValue("85,000");
  await dialog.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  await expect(dialog).not.toBeVisible();

  // Unfolded: bottom mobile bar hides, side navigation rail & quick-add button take over,
  // and hero + pockets arrange in two columns without horizontal overflow.
  await expect(mobileNav).not.toBeVisible();
  const railNav = page.getByRole("navigation", { name: "เมนูหลัก", exact: true });
  await expect(railNav).toBeVisible();
  const railBox = await page.locator(".tx-header").first().boundingBox();
  expect(railBox).not.toBeNull();
  expect(railBox!.width).toBeLessThanOrEqual(104);

  const heroColumns = await page
    .locator(".tax-hero")
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(heroColumns).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: "../../output/playwright/magic-v5-unfolded-tax.png",
    fullPage: true,
  });

  // Switch to Ledger on unfolded screen (724 × 784) and rotate to landscape (784 × 724).
  await page.getByRole("button", { name: "รายรับรายจ่ายของฉัน" }).first().click();
  await expect(page.getByRole("heading", { name: "รายรับรายจ่าย", exact: true })).toBeVisible();
  const ledgerColumnsPortrait = await page
    .locator(".ledger-grid")
    .first()
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(ledgerColumnsPortrait).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.setViewportSize({ width: 784, height: 724 });
  const ledgerColumnsLandscape = await page
    .locator(".ledger-grid")
    .first()
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(ledgerColumnsLandscape).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({
    path: "../../output/playwright/magic-v5-unfolded-ledger.png",
    fullPage: true,
  });

  // Fold back to 353 × 792 cover screen on Ledger and toggle dark theme via UI.
  await page.setViewportSize({ width: 353, height: 792 });
  await expect(page.getByRole("navigation", { name: "เมนูสำหรับหน้าจอเล็ก" }).last()).toBeVisible();
  await page.getByRole("button", { name: "เปิดธีมมืด" }).last().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({
    path: "../../output/playwright/magic-v5-folded-ledger-dark.png",
    fullPage: true,
  });
});

test("Android auto-update banner and settings card notify and launch APK installation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 724, height: 784 });
  await installIpc(page);
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.defineProperty(window, "__ANDROID_UPDATE_CALLS__", { value: calls });
    Object.defineProperty(window, "__TAXLY_ANDROID__", {
      value: {
        getState: () =>
          JSON.stringify({
            supported: true,
            kind: "android",
            phase: "ready",
            currentVersion: "0.1.1",
            latestVersion: "0.1.1+15.9f8e7d6",
            progress: 100,
            error: "",
          }),
        checkForUpdate: (manual: boolean) => {
          calls.push(manual ? "check:manual" : "check:auto");
        },
        startUpdate: () => {
          calls.push("startUpdate");
        },
      },
    });
  });

  await openDashboard(page);
  const banner = page.locator(".update-banner");
  await expect(banner).toContainText("0.1.1+15.9f8e7d6");
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);

  await banner.getByRole("button", { name: "ติดตั้งตอนนี้" }).click();
  const calls = await page.evaluate(
    () => (window as unknown as { __ANDROID_UPDATE_CALLS__: string[] }).__ANDROID_UPDATE_CALLS__,
  );
  expect(calls).toContain("startUpdate");

  // Also check the Privacy settings update card on Android.
  await page.getByRole("button", { name: "ข้อมูลของฉัน", exact: true }).first().click();
  const card = page.getByRole("region", { name: "การอัปเดตแอป" });
  await expect(card).toContainText("รุ่น 0.1.1");
  await expect(card.getByRole("button", { name: "ติดตั้งตอนนี้" })).toBeVisible();
  expect(await lastCall(page, "get_year_workspace")).toBeDefined();
});
