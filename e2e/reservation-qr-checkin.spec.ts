import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";

const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";
const STAFF_PIN = process.env.STAFF_PIN || "8426";
const TEST_DATE = "2026-12-10";
const TEST_NOW_ISO = process.env.DORMDINE_NOW_ISO || "2026-12-10T10:00:00+03:00";

const ISOLATED_SLOT_LUNCH = "e2e_slot_lunch";
const ISOLATED_SLOT_LUNCH_2 = "e2e_slot_lunch_2";
const ISOLATED_SLOT_ENDED = "e2e_slot_ended_bkf";
const ISOLATED_DISH_SOLDOUT = "e2e_dish_soldout";
const STAFF_ADDED_DISH_NAME = "E2E Staff Grilled Salmon";
const DISH_SOLDOUT_NAME = "E2E Sold Out Special";
const EXPIRED_RES_ID = "RESE2EEXP1";
const CANCELLED_RES_ID = "RESE2ECAN1";

const STUDENT_A = {
  studentId: "S20260002",
  studentName: "Mehmet Kaya",
  password: "dorm2026!",
};
const STUDENT_B = {
  studentId: "S20260003",
  studentName: "Zeynep Arslan",
  password: "dorm2026!",
};

let pool: Pool;

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${contextLabel}: horizontal overflow detected (scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth})`
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function cleanupIsolatedTestData() {
  await pool.query(
    "DELETE FROM reservations WHERE id IN ($1, $2) OR slot_id IN ($3, $4, $5) OR student_id IN ($6, $7)",
    [
      EXPIRED_RES_ID,
      CANCELLED_RES_ID,
      ISOLATED_SLOT_LUNCH,
      ISOLATED_SLOT_LUNCH_2,
      ISOLATED_SLOT_ENDED,
      STUDENT_A.studentId,
      STUDENT_B.studentId,
    ]
  );
  await pool.query(
    "DELETE FROM menu_items WHERE id = $1 OR name = $2",
    [ISOLATED_DISH_SOLDOUT, STAFF_ADDED_DISH_NAME]
  );
  await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2, $3)", [
    ISOLATED_SLOT_LUNCH,
    ISOLATED_SLOT_LUNCH_2,
    ISOLATED_SLOT_ENDED,
  ]);
}

test.describe("DormDine Presentation E2E: Separate Staff & Student Sessions, Mobile Viewports (320/390/430px), Time Rules & QR Check-in", () => {
  test.beforeAll(() => {
    pool = new Pool({ connectionString: DATABASE_URL });
  });

  test.beforeEach(async ({ request }) => {
    const initRes = await request.get("/api/slots");
    expect(initRes.ok()).toBeTruthy();

    await cleanupIsolatedTestData();

    await pool.query(
      `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
       VALUES ($1, 'lunch', '12:15', '12:45', 10, 0, FALSE),
              ($2, 'lunch', '12:45', '13:15', 10, 0, FALSE),
              ($3, 'breakfast', '07:30', '08:00', 10, 0, FALSE)`,
      [ISOLATED_SLOT_LUNCH, ISOLATED_SLOT_LUNCH_2, ISOLATED_SLOT_ENDED]
    );
    await pool.query(
      `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
       VALUES ($1, 'lunch', $2, $3, 2, 2, TRUE)`,
      [ISOLATED_DISH_SOLDOUT, TEST_DATE, DISH_SOLDOUT_NAME]
    );
    // Seed an expired breakfast reservation and a cancelled dinner reservation for STUDENT_A
    await pool.query(
      `INSERT INTO reservations (id, student_name, student_id, slot_id, meal, start_time, end_time, date, status)
       VALUES ($1, $2, $3, $4, 'breakfast', '07:30', '08:00', $5, 'active'),
              ($6, $2, $3, $7, 'dinner', '18:30', '19:00', $5, 'cancelled')`,
      [
        EXPIRED_RES_ID,
        STUDENT_A.studentName,
        STUDENT_A.studentId,
        ISOLATED_SLOT_ENDED,
        TEST_DATE,
        CANCELLED_RES_ID,
        "d3",
      ]
    );
  });

  test.afterEach(async () => {
    await cleanupIsolatedTestData();
  });

  test.afterAll(async () => {
    await pool.end();
  });

  test("Full flow in separate Staff & Student sessions (mobile 390px student) -> Menu add -> Reserve -> Minimal QR -> Check-in -> Account switch isolation", async ({
    browser,
    request,
  }) => {
    // 0. Unauthenticated API attempts must return 401
    expect(
      (
        await request.post("/api/reservations", {
          data: { slotId: ISOLATED_SLOT_LUNCH, menuItemId: ISOLATED_DISH_SOLDOUT },
        })
      ).status()
    ).toBe(401);
    expect(
      (
        await request.post("/api/menu", {
          data: { meal: "lunch", date: TEST_DATE, name: "Blocked", quota: 5 },
        })
      ).status()
    ).toBe(401);
    expect((await request.get("/api/reports/export")).status()).toBe(401);

    // ─── Separate Context 1: Staff (Desktop) ──────────────────────────────────
    const staffContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    await staffContext.clock.setFixedTime(new Date(TEST_NOW_ISO));
    const staffPage = await staffContext.newPage();

    await staffPage.goto("/staff");
    await expect(staffPage.locator("#staff-pin-input")).toBeVisible();
    // Production build must NOT show default PIN 1234 hint
    await expect(staffPage.getByText("Default development PIN")).toHaveCount(0);

    await staffPage.locator("#staff-pin-input").fill(STAFF_PIN);
    await staffPage.locator("#staff-pin-submit-btn").click();
    await expect(staffPage.getByText("Staff Verified")).toBeVisible();

    // Clarified stat cards with date scope & data source
    await expect(staffPage.getByTestId("stat-slot-occupancy")).toContainText("Slot Occupancy");
    await expect(staffPage.getByTestId("stat-active-today")).toContainText(TEST_DATE);
    await expect(staffPage.getByTestId("stat-checkedin-today")).toContainText(TEST_DATE);

    // Staff adds a new dish in Menu Management and verifies persistence after reload
    await staffPage.locator("#tab-menu").click();
    await expect(staffPage.locator("#menu-filter-date")).toHaveValue(TEST_DATE);
    await staffPage.locator("#menu-meal-select").selectOption("lunch");
    await staffPage.locator("#menu-name-input").fill(STAFF_ADDED_DISH_NAME);
    await staffPage.locator("#menu-quota-input").fill("12");
    await staffPage.locator("#add-menu-submit-btn").click();

    await expect(staffPage.getByText(`Added "${STAFF_ADDED_DISH_NAME}"`)).toBeVisible();

    // Reload page and confirm dish persisted in PostgreSQL
    await staffPage.reload();
    await expect(staffPage.getByText("Staff Verified")).toBeVisible();
    await staffPage.locator("#tab-menu").click();
    await expect(
      staffPage.locator(`input[value="${STAFF_ADDED_DISH_NAME}"]`)
    ).toBeVisible();

    // ─── Separate Context 2: Student (Mobile 390x844) ─────────────────────────
    const studentContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await studentContext.clock.setFixedTime(new Date(TEST_NOW_ISO));
    const studentPage = await studentContext.newPage();

    // Unauthenticated student redirected to /login
    await studentPage.goto("/");
    await assertNoHorizontalOverflow(studentPage, "Mobile 390px Home (logged out)");

    // Verify single-column meal cards on mobile (390px)
    const breakfastBox = await studentPage.locator("#meal-card-breakfast").boundingBox();
    const lunchBox = await studentPage.locator("#meal-card-lunch").boundingBox();
    expect(breakfastBox && lunchBox).toBeTruthy();
    expect(lunchBox!.y).toBeGreaterThan(breakfastBox!.y + breakfastBox!.height - 4);

    await studentPage.locator("#meal-card-lunch").click();
    await studentPage.locator("#continue-to-slots").click();
    await expect(studentPage).toHaveURL(/\/login\?next=%2Freserve%3Fmeal%3Dlunch/);
    await assertNoHorizontalOverflow(studentPage, "Mobile 390px Login");

    // Sign in as STUDENT_A
    await studentPage.locator("#login-student-id").fill(STUDENT_A.studentId);
    await studentPage.locator("#login-password").fill(STUDENT_A.password);
    await studentPage.locator("#student-login-submit-btn").click();
    await expect(studentPage).toHaveURL(/\/reserve\?meal=lunch/);
    await assertNoHorizontalOverflow(studentPage, "Mobile 390px Reserve");

    // Verify compact mobile account bar shows BOTH student name and ID
    const mobileAccountBar = studentPage
      .getByRole("banner")
      .getByTestId("mobile-student-account-bar");
    await expect(mobileAccountBar).toBeVisible();
    await expect(mobileAccountBar).toContainText(STUDENT_A.studentName);
    await expect(mobileAccountBar).toContainText(STUDENT_A.studentId);

    // Student-only session must get 403 on staff endpoints (menu, slots, reports)
    expect(
      (
        await studentPage.request.post("/api/menu", {
          data: { meal: "lunch", date: TEST_DATE, name: "Hacked", quota: 5 },
        })
      ).status()
    ).toBe(403);
    expect(
      (
        await studentPage.request.post("/api/slots", {
          data: { meal: "lunch", startTime: "14:00", endTime: "14:30", capacity: 10 },
        })
      ).status()
    ).toBe(403);
    expect((await studentPage.request.get("/api/reports/export")).status()).toBe(403);

    // Verify past breakfast slot shows "Ended" and is disabled
    await studentPage.goto("/reserve?meal=breakfast");
    const endedSlotBtn = studentPage.locator(`#slot-${ISOLATED_SLOT_ENDED}`);
    await expect(endedSlotBtn).toBeVisible();
    await expect(endedSlotBtn).toContainText("Ended");
    await expect(endedSlotBtn).toBeDisabled();

    // Go back to lunch reservation
    await studentPage.goto("/reserve?meal=lunch");
    const lunchSlotBtn = studentPage.locator(`#slot-${ISOLATED_SLOT_LUNCH}`);
    await expect(lunchSlotBtn).toBeVisible();
    await lunchSlotBtn.click();

    await expect(studentPage.getByTestId("dish-selection-section")).toBeVisible();
    // Sold-out dish is visible and disabled
    const soldOutDish = studentPage.locator(`#dish-${ISOLATED_DISH_SOLDOUT}`);
    await expect(soldOutDish).toBeVisible();
    await expect(soldOutDish).toBeDisabled();

    // Staff-added dish is visible for student and selectable
    const staffDishBtn = studentPage
      .locator('[data-testid^="dish-card-"]')
      .filter({ hasText: STAFF_ADDED_DISH_NAME });
    await expect(staffDishBtn).toBeVisible();
    await staffDishBtn.click();

    // Summary displays date, slot, and single selected dish
    await expect(studentPage.getByTestId("summary-date")).toHaveText(TEST_DATE);
    await expect(studentPage.getByTestId("summary-time")).toHaveText("12:15 – 12:45");
    await expect(studentPage.getByTestId("summary-dish")).toHaveText(STAFF_ADDED_DISH_NAME);

    await studentPage.locator("#confirm-reservation").click();
    await expect(studentPage.getByText("Reservation Confirmed!")).toBeVisible();

    const reservationId = (
      await studentPage.getByTestId("reservation-id").innerText()
    ).trim();
    expect(reservationId).toMatch(/^RES[A-Z0-9]+$/);

    // Verify minimal QR payload (strictly { id })
    const qrContainer = studentPage.getByTestId("reservation-qr-container");
    await expect(qrContainer.locator("svg")).toBeVisible();
    const rawPayload = await qrContainer.getAttribute("data-qr-payload");
    expect(rawPayload).toBeTruthy();
    expect(JSON.parse(rawPayload!)).toEqual({ id: reservationId });

    // Second active lunch reservation rejected with 409
    const dupRes = await studentPage.request.post("/api/reservations", {
      data: { slotId: ISOLATED_SLOT_LUNCH_2, menuItemId: ISOLATED_DISH_SOLDOUT },
    });
    expect([409]).toContain(dupRes.status());

    // Open My Reservations on mobile (390px)
    await studentPage.locator("#go-to-my-reservations").click();
    await expect(studentPage).toHaveURL(/\/my-reservations$/);
    await assertNoHorizontalOverflow(studentPage, "Mobile 390px My Reservations");

    // Active tab must NOT include the expired breakfast reservation
    await expect(studentPage.locator(`#reservation-item-${EXPIRED_RES_ID}`)).toHaveCount(0);
    await expect(studentPage.locator(`#reservation-item-${reservationId}`)).toBeVisible();
    await expect(
      studentPage.getByTestId(`my-res-dish-${reservationId}`)
    ).toContainText(STAFF_ADDED_DISH_NAME);

    // Open QR on mobile -> verify QR renders full-width BELOW reservation card
    await studentPage.locator(`#show-qr-${reservationId}`).click();
    const cardBox = await studentPage
      .locator(`#reservation-item-${reservationId}`)
      .boundingBox();
    const qrPanelBox = await studentPage
      .getByTestId("my-reservations-qr-panel")
      .boundingBox();
    expect(cardBox && qrPanelBox).toBeTruthy();
    expect(qrPanelBox!.y).toBeGreaterThanOrEqual(cardBox!.y + cardBox!.height - 4);
    await assertNoHorizontalOverflow(studentPage, "Mobile 390px My Reservations with QR");

    // Resize to desktop (1280px) -> verify 2-column side-by-side QR layout is preserved
    await studentPage.setViewportSize({ width: 1280, height: 800 });
    const desktopCardBox = await studentPage
      .locator(`#reservation-item-${reservationId}`)
      .boundingBox();
    const desktopQrBox = await studentPage
      .getByTestId("my-reservations-qr-panel")
      .boundingBox();
    expect(desktopCardBox && desktopQrBox).toBeTruthy();
    expect(desktopQrBox!.x).toBeGreaterThan(desktopCardBox!.x + desktopCardBox!.width - 10);
    await studentPage.setViewportSize({ width: 390, height: 844 });

    // Switch to All Reservations tab -> verify expired & cancelled have NO QR button
    await studentPage.locator("#tab-all-reservations").click();
    const expiredCard = studentPage.locator(`#reservation-item-${EXPIRED_RES_ID}`);
    await expect(expiredCard).toBeVisible();
    await expect(expiredCard).toContainText("Expired");
    await expect(studentPage.locator(`#show-qr-${EXPIRED_RES_ID}`)).toHaveCount(0);
    await expect(studentPage.locator(`#remove-reservation-${EXPIRED_RES_ID}`)).toHaveCount(0);

    const cancelledCard = studentPage.locator(`#reservation-item-${CANCELLED_RES_ID}`);
    await expect(cancelledCard).toBeVisible();
    await expect(cancelledCard).toContainText("Cancelled");
    await expect(studentPage.locator(`#show-qr-${CANCELLED_RES_ID}`)).toHaveCount(0);

    // ─── Separate Context 1: Staff checks in Student A via manual code ────────
    await staffPage.locator("#tab-checkin").click();
    await staffPage.locator("#refresh-btn").click();
    const staffRow = staffPage.getByTestId(`staff-reservation-row-${reservationId}`);
    await expect(staffRow).toBeVisible();
    await expect(staffRow).toContainText(STAFF_ADDED_DISH_NAME);

    // Expired reservation in staff list shows "Expired" and has no Check In button
    const staffExpiredRow = staffPage.getByTestId(
      `staff-reservation-row-${EXPIRED_RES_ID}`
    );
    await expect(staffExpiredRow).toContainText("Expired");
    await expect(staffPage.locator(`#checkin-btn-${EXPIRED_RES_ID}`)).toHaveCount(0);

    await staffPage.locator("#manual-code-input").fill(reservationId);
    await staffPage.locator("#manual-checkin-btn").click();

    const alertBanner = staffPage.locator('main [role="alert"]');
    await expect(alertBanner).toContainText("Check-in Successful!");
    await expect(staffPage.getByTestId("checkin-result-dish")).toContainText(
      STAFF_ADDED_DISH_NAME
    );
    await expect(staffRow).toContainText("Checked In");

    // ─── Student Context: Reload shows Checked In, then logout & switch user ──
    await studentPage.reload();
    await studentPage.locator("#tab-all-reservations").click();
    await expect(
      studentPage.locator(`#reservation-item-${reservationId}`)
    ).toContainText("Checked In");

    // Sign out as STUDENT_A and sign in as STUDENT_B -> STUDENT_A's data must not appear
    await studentPage
      .getByRole("banner")
      .locator("#mobile-student-logout-btn")
      .click();
    await expect(studentPage).toHaveURL(/\/login/);

    await studentPage.locator("#login-student-id").fill(STUDENT_B.studentId);
    await studentPage.locator("#login-password").fill(STUDENT_B.password);
    await studentPage.locator("#student-login-submit-btn").click();
    await studentPage.goto("/my-reservations");

    await expect(studentPage.locator(`#reservation-item-${reservationId}`)).toHaveCount(0);
    await expect(
      studentPage.getByText("No reservations yet", { exact: true })
    ).toBeVisible();

    await staffContext.close();
    await studentContext.close();
  });

  test("Responsive mobile audit across 320px, 390px, and 430px viewports (zero horizontal overflow & single-row scrollable staff tabs)", async ({
    browser,
  }) => {
    const mobileWidths = [320, 390, 430];

    for (const width of mobileWidths) {
      const ctx = await browser.newContext({
        viewport: { width, height: 800 },
      });
      await ctx.clock.setFixedTime(new Date(TEST_NOW_ISO));
      const page = await ctx.newPage();

      // Login & Home
      await page.goto("/login");
      await assertNoHorizontalOverflow(page, `${width}px /login`);

      await page.locator("#login-student-id").fill(STUDENT_A.studentId);
      await page.locator("#login-password").fill(STUDENT_A.password);
      await page.locator("#student-login-submit-btn").click();
      await expect(page).toHaveURL(/\/$/);
      await assertNoHorizontalOverflow(page, `${width}px /`);

      // Reserve
      await page.goto("/reserve?meal=lunch");
      await assertNoHorizontalOverflow(page, `${width}px /reserve`);

      // My Reservations
      await page.goto("/my-reservations");
      await assertNoHorizontalOverflow(page, `${width}px /my-reservations`);

      // Staff Panel (login + single-row scrollable tabs + Menu Management form)
      await page.goto("/staff");
      await assertNoHorizontalOverflow(page, `${width}px /staff login`);
      await page.locator("#staff-pin-input").fill(STAFF_PIN);
      await page.locator("#staff-pin-submit-btn").click();
      await expect(page.getByText("Staff Verified")).toBeVisible();
      await assertNoHorizontalOverflow(page, `${width}px /staff overview`);

      // Verify all staff tabs share a single horizontal row (top coordinates equal)
      const tabTops = await page
        .locator('[data-testid="staff-tabs-row"] > button')
        .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
      expect(new Set(tabTops).size).toBe(1);

      await page.locator("#tab-menu").click();
      await assertNoHorizontalOverflow(page, `${width}px /staff menu`);

      await ctx.close();
    }
  });
});
