import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { installIpc, lastCall, openDashboard } from "./ipc";

async function openLedger(page: Page) {
  await installIpc(page);
  await openDashboard(page);
  await page.getByRole("button", { name: "รายรับรายจ่ายของฉัน" }).first().click();
  await expect(page.getByRole("heading", { name: "รายรับรายจ่าย", exact: true })).toBeVisible();
}
const dialog = (page: Page) => page.getByRole("dialog");

test("records an expense and summarizes the month", async ({ page }) => {
  await openLedger(page);
  await page.getByRole("button", { name: "รายจ่าย", exact: true }).click();
  await dialog(page).getByLabel("วันที่").fill("2026-03-04");
  await dialog(page).getByLabel("จำนวนเงิน (บาท)").fill("1,250.50");
  await dialog(page).getByLabel("บันทึกช่วยจำ").fill("ข้าวเย็น");
  await dialog(page).getByRole("button", { name: "บันทึกรายการ" }).click();
  await expect(dialog(page)).not.toBeVisible();
  expect(await lastCall(page, "save_ledger_entry")).toEqual({
    request: {
      id: null,
      date: "2026-03-04",
      category_id: "expense-food",
      amount: "1250.50",
      note: "ข้าวเย็น",
      tax: null,
    },
  });
  await page.locator(".ledger-month").first().getByLabel("ปี").selectOption("2026");
  await page
    .locator(".ledger-month")
    .first()
    .getByLabel("เดือน", { exact: true })
    .selectOption("3");
  await expect(page.getByRole("region", { name: "สรุปมีนาคม 2569" })).toContainText("1,250.50");
  await expect(page.locator(".ledger-bars").getByText("อาหารและเครื่องดื่ม")).toBeVisible();
});

test("linked income sends its tax details", async ({ page }) => {
  await openLedger(page);
  await page.getByRole("button", { name: "รายรับ", exact: true }).click();
  await dialog(page).getByLabel("วันที่").fill("2026-02-10");
  await dialog(page).getByLabel("จำนวนเงิน (บาท)").fill("10000");
  await dialog(page).getByRole("radio", { name: "รายได้เสริม" }).check();
  await dialog(page)
    .getByText(/นับรายการนี้เป็นรายได้/)
    .click();
  await dialog(page).getByLabel("ผู้จ่ายเงิน / นายจ้าง").fill("ลูกค้า ก");
  await dialog(page).getByRole("button", { name: "3%" }).click();
  await dialog(page).getByRole("button", { name: "บันทึกรายการ" }).click();
  await expect(dialog(page)).not.toBeVisible();
  expect(await lastCall(page, "save_ledger_entry")).toMatchObject({
    request: {
      category_id: "income-side",
      amount: "10000.00",
      tax: { source_label: "ลูกค้า ก", kind: "other", withholding: "300.00" },
    },
  });
  await page.getByRole("button", { name: "รายการ", exact: true }).first().click();
  await page.locator(".ledger-month").first().getByLabel("ปี").selectOption("2026");
  await page
    .locator(".ledger-month")
    .first()
    .getByLabel("เดือน", { exact: true })
    .selectOption("2");
  await expect(page.getByText("นับภาษี")).toBeVisible();
});

test("CSV import maps split columns and skips unreadable rows", async ({ page }) => {
  await openLedger(page);
  await page.getByRole("button", { name: "นำเข้า CSV", exact: true }).first().click();
  await page.getByRole("button", { name: "เลือกไฟล์ CSV" }).click();
  await expect(
    page.getByText("จำนวนเงินอ่านไม่ได้").or(page.getByText("วันที่อ่านไม่ได้")),
  ).toBeVisible();
  await page.getByRole("button", { name: "นำเข้า 2 รายการ" }).click();
  expect(await lastCall(page, "import_ledger_entries")).toEqual({
    rows: [
      { date: "2026-03-01", category_id: "expense-food", amount: "65.00", note: "ร้านกาแฟ" },
      { date: "2026-03-02", category_id: "income-salary", amount: "1500.00", note: "รับโอน" },
    ],
  });
});

test("finds monthly transactions by note, category, and type on a phone", async ({ page }) => {
  await openLedger(page);
  await page.getByRole("button", { name: "รายการ", exact: true }).first().click();
  for (const [date, type, category, note] of [
    ["2026-03-04", "รายจ่าย", "อาหารและเครื่องดื่ม", "Coffee takeout"],
    ["2026-03-05", "รายจ่าย", "เดินทาง", "รถไฟฟ้า"],
    ["2026-03-06", "รายรับ", "รายได้เสริม", "Coffee refund"],
    ["2026-04-04", "รายจ่าย", "อาหารและเครื่องดื่ม", "Coffee April"],
  ]) {
    await page.getByRole("button", { name: "เพิ่มรายการ", exact: true }).click();
    const editor = dialog(page);
    await editor.getByRole("button", { name: type, exact: true }).click();
    await editor.getByRole("radio", { name: category }).check();
    await editor.getByLabel("วันที่").fill(date);
    await editor.getByLabel("จำนวนเงิน (บาท)").fill("100");
    await editor.getByLabel("บันทึกช่วยจำ").fill(note);
    await editor.getByRole("button", { name: "บันทึกรายการ" }).click();
    await expect(editor).not.toBeVisible();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const monthPicker = page.getByRole("group", { name: "เดือนที่แสดง" });
  await monthPicker.getByLabel("ปี", { exact: true }).selectOption("2026");
  const month = monthPicker.getByLabel("เดือน", { exact: true });
  await month.selectOption("3");
  const search = page.getByRole("searchbox", { name: "ค้นหาจากบันทึกหรือหมวดหมู่" });
  const category = page.getByRole("combobox", { name: "หมวดหมู่" });
  const type = page.getByRole("group", { name: "กรองประเภท" });
  const count = page.locator(".table-footer").getByRole("status");

  await search.fill("  COFFEE  ");
  await expect(count).toHaveText("2 จาก 3 รายการ");
  await expect(page.getByText("Coffee takeout")).toBeVisible();
  await expect(page.getByText("Coffee refund")).toBeVisible();
  await expect(page.getByText("Coffee April")).not.toBeVisible();

  await type.getByRole("button", { name: "รายจ่าย" }).click();
  await expect(count).toHaveText("1 จาก 3 รายการ");
  await category.selectOption("expense-transport");
  await expect(page.getByRole("heading", { name: "ไม่พบรายการที่ตรงกัน" })).toBeVisible();
  await search.fill("เดินทาง");
  await expect(page.getByText("รถไฟฟ้า")).toBeVisible();
  await type.getByRole("button", { name: "รายรับ" }).click();
  await expect(category).toHaveValue("");
  await month.selectOption("5");
  await expect(page.getByRole("heading", { name: "ยังไม่มีรายการในพฤษภาคม 2569" })).toBeVisible();

  await month.selectOption("3");
  await page.getByRole("button", { name: "ล้างตัวกรอง" }).press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(month).toHaveValue("3");
  await expect(count).toHaveText("3 รายการ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await test.step("opens the month's matching transactions from the overview", async () => {
    const nav = page.getByRole("navigation", { name: "เมนูสำหรับหน้าจอเล็ก" });
    await nav.getByRole("button", { name: "สรุปรายเดือน" }).click();
    const food = page.getByRole("button", { name: /ดูรายการ อาหารและเครื่องดื่ม/ });
    await expect(food).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const { violations } = await new AxeBuilder({ page })
      .include(".ledger-bars")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);
    await food.focus();
    await expect(food).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { name: "รายการทั้งหมด" })).toBeFocused();
    await expect(monthPicker.getByLabel("ปี", { exact: true })).toHaveValue("2026");
    await expect(month).toHaveValue("3");
    await expect(category).toHaveValue("expense-food");
    await expect(count).toHaveText("1 จาก 3 รายการ");
    await expect(page.getByText("Coffee takeout")).toBeVisible();
    await expect(page.getByText("รถไฟฟ้า")).toHaveCount(0);
    await expect(page.getByText("Coffee refund")).toHaveCount(0);
    await expect(page.getByText("Coffee April")).toHaveCount(0);

    await nav.getByRole("button", { name: "สรุปรายเดือน" }).click();
    await page.getByRole("button", { name: /ดูรายการ เดินทาง/ }).click();
    await expect(category).toHaveValue("expense-transport");
    await expect(page.getByText("รถไฟฟ้า")).toBeVisible();

    await nav.getByRole("button", { name: "สรุปรายเดือน" }).click();
    await nav.getByRole("button", { name: "รายการ", exact: true }).click();
    await expect(category).toHaveValue("");
    await expect(count).toHaveText("3 รายการ");
  });
});

test("ledger screens are accessible and fit a phone", async ({ page }) => {
  await openLedger(page);
  for (const name of ["สรุปรายเดือน", "รายการ", "หมวดหมู่", "นำเข้า CSV"]) {
    await page.getByRole("button", { name, exact: true }).first().click();
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      name,
    ).toEqual([]);
  }
  await page.getByRole("button", { name: "สรุปรายเดือน", exact: true }).first().click();
  await page.getByRole("button", { name: "รายจ่าย", exact: true }).click();
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: "../../output/playwright/ledger-mobile.png", fullPage: true });
});
