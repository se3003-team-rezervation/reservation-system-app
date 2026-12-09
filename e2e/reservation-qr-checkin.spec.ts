import { test, expect } from "@playwright/test";
import { Pool } from "pg";

const DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";
const STAFF_PIN = process.env.STAFF_PIN || "1234";

const ISOLATED_SLOT_ID = "e2e_slot_lunch";
const TEST_STUDENT_NAME = "E2E Test Student";
const TEST_STUDENT_ID = "E2E2026001";

let pool: Pool;

async function cleanupIsolatedTestData() {
  await pool.query(
    "DELETE FROM reservations WHERE slot_id = $1 OR student_id = $2",
    [ISOLATED_SLOT_ID, TEST_STUDENT_ID]
  );
  await pool.query("DELETE FROM time_slots WHERE id = $1", [ISOLATED_SLOT_ID]);
}

test.describe("End-to-End Flow: Reservation -> QR Display -> Staff Manual Code Check-in", () => {
  test.beforeAll(() => {
    pool = new Pool({ connectionString: DATABASE_URL });
  });

  test.beforeEach(async ({ request }) => {
    // Ensure PostgreSQL schema is initialized by the application before seeding isolated E2E data
    const initRes = await request.get("/api/slots");
    expect(initRes.ok()).toBeTruthy();

    await cleanupIsolatedTestData();

    await pool.query(
      `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
       VALUES ($1, 'lunch', '12:15', '12:45', 10, 0, FALSE)`,
      [ISOLATED_SLOT_ID]
    );
  });

  test.afterEach(async () => {
    await cleanupIsolatedTestData();
  });

  test.afterAll(async () => {
    await pool.end();
  });

  test("student reserves a slot, views QR in My Reservations, and staff checks in via manual code", async ({
    page,
    request,
  }) => {
    // 1. Student selects meal and enters sample student details on Home page
    await page.goto("/");
    await page.locator("#student-name").fill(TEST_STUDENT_NAME);
    await page.locator("#student-id").fill(TEST_STUDENT_ID);
    await page.locator("#meal-card-lunch").click();
    await page.locator("#continue-to-slots").click();

    await expect(page).toHaveURL(/\/reserve\?meal=lunch/);

    // 2. Student selects the isolated PostgreSQL lunch slot and confirms reservation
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

    // Verify PostgreSQL persisted the active reservation and incremented slot booked count
    const preCheckInDb = await pool.query(
      "SELECT status, slot_id FROM reservations WHERE id = $1",
      [reservationId]
    );
    expect(preCheckInDb.rows).toHaveLength(1);
    expect(preCheckInDb.rows[0].status).toBe("active");
    expect(preCheckInDb.rows[0].slot_id).toBe(ISOLATED_SLOT_ID);

    const slotDbAfterBook = await pool.query(
      "SELECT booked FROM time_slots WHERE id = $1",
      [ISOLATED_SLOT_ID]
    );
    expect(slotDbAfterBook.rows[0].booked).toBe(1);

    // 3. Student opens My Reservations and views the QR code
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

    // 4. Staff logs in with PIN and checks in the reservation using manual code entry
    await page.goto("/staff");
    await expect(page.locator("#staff-pin-input")).toBeVisible();
    await page.locator("#staff-pin-input").fill(STAFF_PIN);
    await page.locator("#staff-pin-submit-btn").click();

    await expect(page.getByText("Staff Verified")).toBeVisible();

    await page.locator("#tab-checkin").click();

    // Confirm reservation is initially listed as Active in Staff Panel
    const staffRow = page.getByTestId(`staff-reservation-row-${reservationId}`);
    await expect(staffRow).toBeVisible();
    await expect(staffRow).toContainText("Active");
    await expect(page.locator(`#checkin-btn-${reservationId}`)).toBeVisible();

    // Perform manual reservation code check-in (NOT camera scanning)
    await page.locator("#manual-code-input").fill(reservationId);
    await page.locator("#manual-checkin-btn").click();

    // Assert visual check-in confirmation banner (scoped inside main to exclude Next.js route announcer)
    const alertBanner = page.locator('main [role="alert"]');
    await expect(alertBanner).toBeVisible();
    await expect(alertBanner).toContainText("Check-in Successful!");
    await expect(alertBanner).toContainText("CONFIRMED");
    await expect(alertBanner).toContainText(
      `Welcome, ${TEST_STUDENT_NAME}! (${TEST_STUDENT_ID})`
    );

    // Assert reservation status updated in Staff UI (Active -> Checked In)
    await expect(page.locator(`#checkin-btn-${reservationId}`)).toBeHidden();
    await expect(staffRow).toContainText("Checked In");

    // 5. Verify status change in API and PostgreSQL database
    const apiCheck = await request.get(`/api/reservations/${reservationId}`);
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
