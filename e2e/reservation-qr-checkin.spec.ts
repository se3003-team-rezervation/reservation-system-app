import { test, expect } from "@playwright/test";
import { Pool } from "pg";

const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";
const STAFF_PIN = process.env.STAFF_PIN || "1234";

const ISOLATED_SLOT_ID = "e2e_slot_lunch";
const ISOLATED_SLOT_ID_2 = "e2e_slot_lunch_2";
const ISOLATED_DISH_AVAILABLE = "e2e_dish_avail";
const ISOLATED_DISH_SOLDOUT = "e2e_dish_soldout";
const DISH_AVAILABLE_NAME = "E2E Grilled Chicken Plate";
const DISH_SOLDOUT_NAME = "E2E Sold Out Special";
const TEST_STUDENT_NAME = "Mehmet Kaya";
const TEST_STUDENT_ID = "S20260002";
const TEST_STUDENT_PASSWORD = "dorm2026!";

let pool: Pool;

function todayDateString(): string {
  return new Date().toISOString().split("T")[0];
}

async function cleanupIsolatedTestData() {
  await pool.query(
    "DELETE FROM reservations WHERE slot_id IN ($1, $2) OR student_id = $3",
    [ISOLATED_SLOT_ID, ISOLATED_SLOT_ID_2, TEST_STUDENT_ID]
  );
  await pool.query("DELETE FROM menu_items WHERE id IN ($1, $2)", [
    ISOLATED_DISH_AVAILABLE,
    ISOLATED_DISH_SOLDOUT,
  ]);
  await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2)", [
    ISOLATED_SLOT_ID,
    ISOLATED_SLOT_ID_2,
  ]);
}

test.describe("End-to-End Flow: Student Login -> Meal -> Slot -> Dish Selection -> QR -> Staff Manual Code Check-in", () => {
  test.beforeAll(() => {
    pool = new Pool({ connectionString: DATABASE_URL });
  });

  test.beforeEach(async ({ request }) => {
    const initRes = await request.get("/api/slots");
    expect(initRes.ok()).toBeTruthy();

    await cleanupIsolatedTestData();

    const today = todayDateString();
    await pool.query(
      `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
       VALUES ($1, 'lunch', '12:15', '12:45', 10, 0, FALSE),
              ($2, 'lunch', '12:45', '13:15', 10, 0, FALSE)`,
      [ISOLATED_SLOT_ID, ISOLATED_SLOT_ID_2]
    );
    await pool.query(
      `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
       VALUES ($1, 'lunch', $2, $3, 5, 0, TRUE),
              ($4, 'lunch', $2, $5, 2, 2, TRUE)`,
      [
        ISOLATED_DISH_AVAILABLE,
        today,
        DISH_AVAILABLE_NAME,
        ISOLATED_DISH_SOLDOUT,
        DISH_SOLDOUT_NAME,
      ]
    );
  });

  test.afterEach(async () => {
    await cleanupIsolatedTestData();
  });

  test.afterAll(async () => {
    await pool.end();
  });

  test("unauthenticated redirect, student login, time slot + dish selection (sold-out disabled), QR display, and staff manual check-in", async ({
    page,
    request,
  }) => {
    const today = todayDateString();

    // 0. Direct unauthenticated reservation API attempt must return 401
    const unauthApiRes = await request.post("/api/reservations", {
      data: { slotId: ISOLATED_SLOT_ID, menuItemId: ISOLATED_DISH_AVAILABLE },
    });
    expect(unauthApiRes.status()).toBe(401);

    // 1. Unauthenticated user clicks "Reserve" in navbar -> redirected to /login
    await page.goto("/");
    await page.locator("#nav-reserve-link").click();
    await expect(page).toHaveURL(/\/login/);

    // 2. Unauthenticated user picks Lunch and clicks "Choose Time Slot" -> redirected to /login?next=/reserve?meal=lunch
    await page.goto("/");
    await page.locator("#meal-card-lunch").click();
    await page.locator("#continue-to-slots").click();
    await expect(page).toHaveURL(/\/login\?next=%2Freserve%3Fmeal%3Dlunch/);

    // Unregistered student ID must be rejected (no open signup)
    await page.locator("#login-student-id").fill("S99999999");
    await page.locator("#login-password").fill("invalid");
    await page.locator("#student-login-submit-btn").click();
    await expect(page.locator('main [role="alert"]')).toContainText(
      "Invalid student ID or password"
    );

    // 3. Pre-defined student signs in and automatically returns to /reserve?meal=lunch
    await page.locator("#login-student-id").fill(TEST_STUDENT_ID);
    await page.locator("#login-password").fill(TEST_STUDENT_PASSWORD);
    await page.locator("#student-login-submit-btn").click();

    await expect(page).toHaveURL(/\/reserve\?meal=lunch/);

    // Verify locked student identity from server session
    const reserveNameInput = page.getByTestId("reserve-student-name");
    const reserveIdInput = page.getByTestId("reserve-student-id");
    await expect(reserveNameInput).toHaveValue(TEST_STUDENT_NAME);
    await expect(reserveNameInput).toHaveAttribute("readonly", "");
    await expect(reserveIdInput).toHaveValue(TEST_STUDENT_ID);
    await expect(reserveIdInput).toHaveAttribute("readonly", "");

    // 4. Student selects isolated time slot -> Dish selection appears
    const slotButton = page.locator(`#slot-${ISOLATED_SLOT_ID}`);
    await expect(slotButton).toBeVisible();
    await expect(slotButton).toContainText("12:15 – 12:45");
    await slotButton.click();

    await expect(page.getByTestId("dish-selection-section")).toBeVisible();

    // Sold-out dish is visible but disabled (cannot be selected)
    const soldOutDish = page.locator(`#dish-${ISOLATED_DISH_SOLDOUT}`);
    await expect(soldOutDish).toBeVisible();
    await expect(soldOutDish).toContainText(DISH_SOLDOUT_NAME);
    await expect(soldOutDish).toContainText("Sold Out");
    await expect(soldOutDish).toBeDisabled();

    // Confirm button remains disabled until a dish is selected
    await expect(page.locator("#confirm-reservation")).toBeDisabled();

    // Select available dish -> Summary displays date, time slot, and selected dish together
    const availDish = page.locator(`#dish-${ISOLATED_DISH_AVAILABLE}`);
    await expect(availDish).toBeVisible();
    await expect(availDish).toContainText(DISH_AVAILABLE_NAME);
    await expect(availDish).toContainText("5 portions available");
    await availDish.click();

    const summary = page.getByTestId("reservation-summary");
    await expect(summary).toBeVisible();
    await expect(page.getByTestId("summary-date")).toHaveText(today);
    await expect(page.getByTestId("summary-time")).toHaveText("12:15 – 12:45");
    await expect(page.getByTestId("summary-dish")).toHaveText(DISH_AVAILABLE_NAME);

    // Confirm reservation
    await page.locator("#confirm-reservation").click();

    await expect(page.getByText("Reservation Confirmed!")).toBeVisible();
    await expect(page.getByTestId("reservation-dish")).toHaveText(DISH_AVAILABLE_NAME);

    const reservationIdLocator = page.getByTestId("reservation-id");
    await expect(reservationIdLocator).toBeVisible();
    const reservationId = (await reservationIdLocator.innerText()).trim();
    expect(reservationId).toMatch(/^RES[A-Z0-9]+$/);

    // Assert confirmation QR code SVG is rendered visibly
    const confirmQrSvg = page
      .getByTestId("reservation-qr-container")
      .locator("svg");
    await expect(confirmQrSvg).toBeVisible();
    const confirmQrBox = await confirmQrSvg.boundingBox();
    expect(confirmQrBox).not.toBeNull();
    expect(confirmQrBox!.width).toBeGreaterThan(100);
    expect(confirmQrBox!.height).toBeGreaterThan(100);

    // Verify PostgreSQL persisted reservation + selected dish + incremented both slot and dish quotas
    const preCheckInDb = await pool.query(
      "SELECT status, slot_id, student_id, menu_item_id, menu_item_name FROM reservations WHERE id = $1",
      [reservationId]
    );
    expect(preCheckInDb.rows).toHaveLength(1);
    expect(preCheckInDb.rows[0].status).toBe("active");
    expect(preCheckInDb.rows[0].slot_id).toBe(ISOLATED_SLOT_ID);
    expect(preCheckInDb.rows[0].student_id).toBe(TEST_STUDENT_ID);
    expect(preCheckInDb.rows[0].menu_item_id).toBe(ISOLATED_DISH_AVAILABLE);
    expect(preCheckInDb.rows[0].menu_item_name).toBe(DISH_AVAILABLE_NAME);

    const slotDbAfterBook = await pool.query(
      "SELECT booked FROM time_slots WHERE id = $1",
      [ISOLATED_SLOT_ID]
    );
    expect(slotDbAfterBook.rows[0].booked).toBe(1);

    const dishDbAfterBook = await pool.query(
      "SELECT reserved FROM menu_items WHERE id = $1",
      [ISOLATED_DISH_AVAILABLE]
    );
    expect(dishDbAfterBook.rows[0].reserved).toBe(1);

    // Verify second active reservation for the same meal is rejected with 409
    const duplicateAttempt = await page.request.post("/api/reservations", {
      data: { slotId: ISOLATED_SLOT_ID_2, menuItemId: ISOLATED_DISH_AVAILABLE },
    });
    expect(duplicateAttempt.status()).toBe(409);

    // 5. Student opens My Reservations -> sees selected dish and views QR code
    await page.locator("#go-to-my-reservations").click();
    await expect(page).toHaveURL(/\/my-reservations$/);

    const reservationCard = page.locator(`#reservation-item-${reservationId}`);
    await expect(reservationCard).toBeVisible();
    await expect(reservationCard).toContainText("Active");
    await expect(reservationCard).toContainText(reservationId);
    await expect(page.getByTestId(`my-res-dish-${reservationId}`)).toContainText(
      DISH_AVAILABLE_NAME
    );

    await page.locator(`#show-qr-${reservationId}`).click();

    const myReservationsMain = page
      .locator("main")
      .filter({ has: page.getByRole("heading", { name: "My Reservations" }) });
    const myResQrContainer = myReservationsMain.getByTestId(
      "reservation-qr-container"
    );
    await expect(myResQrContainer).toBeVisible();
    const myResQrSvg = myResQrContainer.locator("svg");
    await expect(myResQrSvg).toBeVisible();
    await expect(myResQrSvg.locator("path").first()).toBeVisible();
    const myResQrBox = await myResQrSvg.boundingBox();
    expect(myResQrBox).not.toBeNull();
    expect(myResQrBox!.width).toBeGreaterThan(100);
    expect(myResQrBox!.height).toBeGreaterThan(100);
    await expect(myReservationsMain.getByTestId("reservation-id")).toHaveText(
      reservationId
    );
    await expect(myReservationsMain.getByTestId("reservation-dish")).toHaveText(
      DISH_AVAILABLE_NAME
    );

    // 6. Staff logs in with PIN and checks in via manual code entry (NOT camera scan)
    await page.goto("/staff");
    await expect(page.locator("#staff-pin-input")).toBeVisible();
    await page.locator("#staff-pin-input").fill(STAFF_PIN);
    await page.locator("#staff-pin-submit-btn").click();

    await expect(page.getByText("Staff Verified")).toBeVisible();
    await page.locator("#tab-checkin").click();

    const staffRow = page.getByTestId(`staff-reservation-row-${reservationId}`);
    await expect(staffRow).toBeVisible();
    await expect(staffRow).toContainText("Active");
    await expect(staffRow).toContainText(DISH_AVAILABLE_NAME);
    await expect(page.locator(`#checkin-btn-${reservationId}`)).toBeVisible();

    await page.locator("#manual-code-input").fill(reservationId);
    await page.locator("#manual-checkin-btn").click();

    const alertBanner = page.locator('main [role="alert"]');
    await expect(alertBanner).toBeVisible();
    await expect(alertBanner).toContainText("Check-in Successful!");
    await expect(alertBanner).toContainText("CONFIRMED");
    await expect(alertBanner).toContainText(
      `Welcome, ${TEST_STUDENT_NAME}! (${TEST_STUDENT_ID})`
    );
    await expect(page.getByTestId("checkin-result-dish")).toContainText(
      DISH_AVAILABLE_NAME
    );

    await expect(page.locator(`#checkin-btn-${reservationId}`)).toBeHidden();
    await expect(staffRow).toContainText("Checked In");

    // 7. Verify status & selected dish in API and PostgreSQL database
    const apiCheck = await page.request.get(`/api/reservations/${reservationId}`);
    expect(apiCheck.status()).toBe(200);
    const apiBody = await apiCheck.json();
    expect(apiBody.id).toBe(reservationId);
    expect(apiBody.status).toBe("checked-in");
    expect(apiBody.menuItemName).toBe(DISH_AVAILABLE_NAME);

    const postCheckInDb = await pool.query(
      "SELECT status, menu_item_name FROM reservations WHERE id = $1",
      [reservationId]
    );
    expect(postCheckInDb.rows).toHaveLength(1);
    expect(postCheckInDb.rows[0].status).toBe("checked-in");
    expect(postCheckInDb.rows[0].menu_item_name).toBe(DISH_AVAILABLE_NAME);
  });
});
