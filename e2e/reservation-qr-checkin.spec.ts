import { test, expect } from "@playwright/test";
import { Pool } from "pg";

const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";
const STAFF_PIN = process.env.STAFF_PIN || "1234";

const ISOLATED_SLOT_ID = "e2e_slot_lunch";
const ISOLATED_SLOT_ID_2 = "e2e_slot_lunch_2";
const TEST_STUDENT_NAME = "Ayse Demir";
const TEST_STUDENT_ID = "S20260001";
const TEST_STUDENT_PASSWORD = "dorm2026!";

let pool: Pool;

async function cleanupIsolatedTestData() {
  await pool.query(
    "DELETE FROM reservations WHERE slot_id IN ($1, $2) OR student_id = $3",
    [ISOLATED_SLOT_ID, ISOLATED_SLOT_ID_2, TEST_STUDENT_ID]
  );
  await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2)", [
    ISOLATED_SLOT_ID,
    ISOLATED_SLOT_ID_2,
  ]);
}

test.describe("End-to-End Flow: Student Login -> Reservation -> QR Display -> Staff Manual Code Check-in", () => {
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
              ($2, 'lunch', '12:45', '13:15', 10, 0, FALSE)`,
      [ISOLATED_SLOT_ID, ISOLATED_SLOT_ID_2]
    );
  });

  test.afterEach(async () => {
    await cleanupIsolatedTestData();
  });

  test.afterAll(async () => {
    await pool.end();
  });

  test("unauthenticated user is redirected to student login, signs in, books a slot with locked identity, opens QR, and staff checks in via manual code", async ({
    page,
    request,
  }) => {
    // 0. Direct unauthenticated reservation API attempt must return 401
    const unauthApiRes = await request.post("/api/reservations", {
      data: { slotId: ISOLATED_SLOT_ID },
    });
    expect(unauthApiRes.status()).toBe(401);

    // 1. Unauthenticated user clicks "Reserve" in navbar -> redirected to /login
    await page.goto("/");
    await page.locator("#nav-reserve-link").click();
    await expect(page).toHaveURL(/\/login/);

    // 2. Unauthenticated user returns to home, picks Lunch, clicks "Choose Time Slot" -> redirected to /login?next=/reserve?meal=lunch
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

    // Verify student identity is loaded from server session and non-editable (readOnly)
    const reserveNameInput = page.getByTestId("reserve-student-name");
    const reserveIdInput = page.getByTestId("reserve-student-id");
    await expect(reserveNameInput).toHaveValue(TEST_STUDENT_NAME);
    await expect(reserveNameInput).toHaveAttribute("readonly", "");
    await expect(reserveIdInput).toHaveValue(TEST_STUDENT_ID);
    await expect(reserveIdInput).toHaveAttribute("readonly", "");

    // 4. Student selects the isolated PostgreSQL lunch slot and confirms reservation
    const slotButton = page.locator(`#slot-${ISOLATED_SLOT_ID}`);
    await expect(slotButton).toBeVisible();
    await expect(slotButton).toContainText("12:15 – 12:45");
    await expect(slotButton).toContainText("10 available");

    await slotButton.click();
    await page.locator("#confirm-reservation").click();

    await expect(page.getByText("Reservation Confirmed!")).toBeVisible();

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

    // Verify PostgreSQL persisted the active reservation with session owner & incremented booked count
    const preCheckInDb = await pool.query(
      "SELECT status, slot_id, student_id, student_name FROM reservations WHERE id = $1",
      [reservationId]
    );
    expect(preCheckInDb.rows).toHaveLength(1);
    expect(preCheckInDb.rows[0].status).toBe("active");
    expect(preCheckInDb.rows[0].slot_id).toBe(ISOLATED_SLOT_ID);
    expect(preCheckInDb.rows[0].student_id).toBe(TEST_STUDENT_ID);
    expect(preCheckInDb.rows[0].student_name).toBe(TEST_STUDENT_NAME);

    const slotDbAfterBook = await pool.query(
      "SELECT booked FROM time_slots WHERE id = $1",
      [ISOLATED_SLOT_ID]
    );
    expect(slotDbAfterBook.rows[0].booked).toBe(1);

    // Verify second active reservation for the same meal is rejected with 409
    const duplicateAttempt = await page.request.post("/api/reservations", {
      data: { slotId: ISOLATED_SLOT_ID_2 },
    });
    expect(duplicateAttempt.status()).toBe(409);

    // 5. Student opens My Reservations and views the QR code
    await page.locator("#go-to-my-reservations").click();
    await expect(page).toHaveURL(/\/my-reservations$/);

    const reservationCard = page.locator(`#reservation-item-${reservationId}`);
    await expect(reservationCard).toBeVisible();
    await expect(reservationCard).toContainText("Active");
    await expect(reservationCard).toContainText(reservationId);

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

    // 6. Staff logs in with PIN and checks in the reservation using manual code entry (NOT camera scan)
    await page.goto("/staff");
    await expect(page.locator("#staff-pin-input")).toBeVisible();
    await page.locator("#staff-pin-input").fill(STAFF_PIN);
    await page.locator("#staff-pin-submit-btn").click();

    await expect(page.getByText("Staff Verified")).toBeVisible();
    await page.locator("#tab-checkin").click();

    const staffRow = page.getByTestId(`staff-reservation-row-${reservationId}`);
    await expect(staffRow).toBeVisible();
    await expect(staffRow).toContainText("Active");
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

    await expect(page.locator(`#checkin-btn-${reservationId}`)).toBeHidden();
    await expect(staffRow).toContainText("Checked In");

    // 7. Verify status change in API (using authenticated page context) and PostgreSQL database
    const apiCheck = await page.request.get(`/api/reservations/${reservationId}`);
    expect(apiCheck.status()).toBe(200);
    const apiBody = await apiCheck.json();
    expect(apiBody.id).toBe(reservationId);
    expect(apiBody.status).toBe("checked-in");

    const postCheckInDb = await pool.query(
      "SELECT status FROM reservations WHERE id = $1",
      [reservationId]
    );
    expect(postCheckInDb.rows).toHaveLength(1);
    expect(postCheckInDb.rows[0].status).toBe("checked-in");
  });
});
