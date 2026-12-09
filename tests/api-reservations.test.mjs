import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Configure isolated store path and deterministic Europe/Istanbul clock for test
const testStoreDir = await fs.mkdtemp(path.join(os.tmpdir(), "dormdine-api-test-"));
process.env.DORMDINE_STORAGE = "file";
process.env.DORM_DINE_STORE_PATH = path.join(testStoreDir, "test-dormdine.json");
process.env.DORMDINE_ALLOW_TEST_CLOCK = "1";
process.env.DORMDINE_NOW_ISO = "2026-12-10T06:30:00+03:00";

const { getDb, saveDb, resetDb } = await import("../lib/store.ts");
const {
  createStudentSessionToken,
  createStaffSessionToken,
  STUDENT_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
} = await import("../lib/auth.ts");
const { GET: getReservations, POST: createReservation } = await import(
  "../app/api/reservations/route.ts"
);
const {
  GET: getReservationById,
  PATCH: updateReservation,
  DELETE: deleteReservation,
} = await import("../app/api/reservations/[id]/route.ts");
const { POST: createSlot } = await import("../app/api/slots/route.ts");
const { PATCH: updateSlot, DELETE: deleteSlot } = await import(
  "../app/api/slots/[id]/route.ts"
);

const STUDENT_1 = { role: "student", studentId: "S20260001", studentName: "Ayse Demir" };
const STUDENT_2 = { role: "student", studentId: "S20260002", studentName: "Mehmet Kaya" };
const DEMO_STUDENT = { role: "student", studentId: "S12345", studentName: "Demo Student" };

function studentCookie(student) {
  return `${STUDENT_SESSION_COOKIE}=${createStudentSessionToken(student)}`;
}

const STAFF_COOKIE = `${STAFF_SESSION_COOKIE}=${createStaffSessionToken()}`;

test("Unit & Integration tests for /api/reservations routes (Auth, Ownership, Menu & Quotas)", async (t) => {
  await t.test("unauthenticated requests are rejected with 401", async () => {
    await resetDb();

    const getRes = await getReservations(new Request("http://localhost/api/reservations"));
    assert.equal(getRes.status, 401);

    const postRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_l1" }),
      })
    );
    assert.equal(postRes.status, 401);

    const getByIdRes = await getReservationById(
      new Request("http://localhost/api/reservations/RES001"),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(getByIdRes.status, 401);

    const delRes = await deleteReservation(
      new Request("http://localhost/api/reservations/RES001", { method: "DELETE" }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(delRes.status, 401);

    const patchRes = await updateReservation(
      new Request("http://localhost/api/reservations/RES001", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(patchRes.status, 401);
  });

  await t.test("staff-only session receives 403 when attempting student reservation actions", async () => {
    await resetDb();

    const postRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_l1" }),
      })
    );
    assert.equal(postRes.status, 403);

    const mineRes = await getReservations(
      new Request("http://localhost/api/reservations?mine=true", {
        headers: { Cookie: STAFF_COOKIE },
      })
    );
    assert.equal(mineRes.status, 403);

    const delRes = await deleteReservation(
      new Request("http://localhost/api/reservations/RES001", {
        method: "DELETE",
        headers: { Cookie: STAFF_COOKIE },
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(delRes.status, 403);
  });

  await t.test("GET /api/reservations returns all reservations for staff and only own for student", async () => {
    await resetDb();

    const staffRes = await getReservations(
      new Request("http://localhost/api/reservations", {
        headers: { Cookie: STAFF_COOKIE },
      })
    );
    assert.equal(staffRes.status, 200);
    const staffData = await staffRes.json();
    assert.ok(Array.isArray(staffData));
    assert.ok(staffData.some((r) => r.id === "RES001"));

    const studentRes = await getReservations(
      new Request("http://localhost/api/reservations", {
        headers: { Cookie: studentCookie(STUDENT_1) },
      })
    );
    assert.equal(studentRes.status, 200);
    const studentData = await studentRes.json();
    assert.equal(studentData.length, 0);
  });

  await t.test("POST /api/reservations rejects missing slotId or menuItemId with 400", async () => {
    await resetDb();
    const missingBoth = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({}),
      })
    );
    assert.equal(missingBoth.status, 400);

    const missingDish = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ slotId: "l1" }),
      })
    );
    assert.equal(missingDish.status, 400);
  });

  await t.test("POST /api/reservations returns 404 when slot does not exist", async () => {
    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: "nonexistent-slot-id", menuItemId: "m_l1" }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.error, "Slot not found");
  });

  await t.test("POST /api/reservations rejects disabled slot with 400", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots[0]; // breakfast slot b1
    slot.disabled = true;
    await saveDb();

    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: slot.id, menuItemId: "m_b1" }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error, "This slot is currently disabled");
  });

  await t.test("POST /api/reservations rejects full slot (409) without consuming dish quota", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots.find((s) => s.id === "b3");
    const dish = db.menuItems.find((m) => m.id === "m_b1");
    assert.ok(slot && dish);
    slot.booked = slot.capacity;
    const initialDishReserved = dish.reserved;
    await saveDb();

    const res = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ slotId: slot.id, menuItemId: dish.id }),
      })
    );
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, "Slot is full");

    const updatedDb = await getDb();
    assert.equal(updatedDb.menuItems.find((m) => m.id === dish.id).reserved, initialDishReserved);
  });

  await t.test("POST /api/reservations rejects sold-out dish (409) and wrong-meal dish (400) without consuming slot capacity", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots.find((s) => s.id === "l1");
    const initialBooked = slot.booked;

    // m_l4 is seeded as sold out (20/20)
    const soldOutRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_l4" }),
      })
    );
    assert.equal(soldOutRes.status, 409);
    assert.equal((await soldOutRes.json()).error, "Selected dish is sold out");

    // Wrong meal dish (breakfast dish m_b1 for lunch slot l1)
    const wrongMealRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_b1" }),
      })
    );
    assert.equal(wrongMealRes.status, 400);

    const updatedDb = await getDb();
    assert.equal(updatedDb.slots.find((s) => s.id === "l1").booked, initialBooked);
  });

  await t.test("POST /api/reservations derives owner from session and increments both slot capacity and dish quota", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots.find((s) => s.id === "l1");
    const dish = db.menuItems.find((m) => m.id === "m_l1");
    assert.ok(slot && dish);
    const initialBooked = slot.booked;
    const initialDishReserved = dish.reserved;

    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({
        studentName: "Spoofed Attacker",
        studentId: "S20260002",
        slotId: "l1",
        menuItemId: "m_l1",
      }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.studentName, STUDENT_1.studentName);
    assert.equal(data.studentId, STUDENT_1.studentId);
    assert.equal(data.menuItemId, "m_l1");
    assert.equal(data.menuItemName, dish.name);
    assert.equal(data.status, "active");
    assert.ok(data.id.startsWith("RES"));

    const updatedDb = await getDb();
    assert.equal(updatedDb.slots.find((s) => s.id === "l1").booked, initialBooked + 1);
    assert.equal(updatedDb.menuItems.find((m) => m.id === "m_l1").reserved, initialDishReserved + 1);
  });

  await t.test("POST /api/reservations rejects second active reservation for same student/meal with 409", async () => {
    const reqDuplicate = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: "l2", menuItemId: "m_l2" }),
    });

    const res = await createReservation(reqDuplicate);
    assert.equal(res.status, 409);
    const data = await res.json();
    assert.equal(data.error, "You already have a reservation for this meal");
  });

  await t.test("another student cannot view (GET) or cancel (DELETE) someone else's reservation (403)", async () => {
    const db = await getDb();
    const s1Res = db.reservations.find((r) => r.studentId === STUDENT_1.studentId);
    assert.ok(s1Res);

    const getOther = await getReservationById(
      new Request(`http://localhost/api/reservations/${s1Res.id}`, {
        headers: { Cookie: studentCookie(STUDENT_2) },
      }),
      { params: Promise.resolve({ id: s1Res.id }) }
    );
    assert.equal(getOther.status, 403);

    const delOther = await deleteReservation(
      new Request(`http://localhost/api/reservations/${s1Res.id}`, {
        method: "DELETE",
        headers: { Cookie: studentCookie(STUDENT_2) },
      }),
      { params: Promise.resolve({ id: s1Res.id }) }
    );
    assert.equal(delOther.status, 403);

    const getOwn = await getReservationById(
      new Request(`http://localhost/api/reservations/${s1Res.id}`, {
        headers: { Cookie: studentCookie(STUDENT_1) },
      }),
      { params: Promise.resolve({ id: s1Res.id }) }
    );
    assert.equal(getOwn.status, 200);
  });

  await t.test("PATCH /api/reservations/[id] requires staff role (student gets 403, staff checks in)", async () => {
    const db = await getDb();
    const reservation = db.reservations.find((r) => r.studentId === STUDENT_1.studentId);
    assert.ok(reservation);

    const studentPatch = await updateReservation(
      new Request(`http://localhost/api/reservations/${reservation.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie(STUDENT_1),
        },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: reservation.id }) }
    );
    assert.equal(studentPatch.status, 403);

    const staffPatch = await updateReservation(
      new Request(`http://localhost/api/reservations/${reservation.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: STAFF_COOKIE,
        },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: reservation.id }) }
    );
    assert.equal(staffPatch.status, 200);
    const data = await staffPatch.json();
    assert.equal(data.status, "checked-in");
    assert.equal(data.menuItemId, "m_l1");

    const secondRes = await updateReservation(
      new Request(`http://localhost/api/reservations/${reservation.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: STAFF_COOKIE,
        },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: reservation.id }) }
    );
    assert.equal(secondRes.status, 409);
  });

  await t.test("owner cancellation releases BOTH slot capacity and dish quota and allows rebooking", async () => {
    await resetDb();
    const dbBefore = await getDb();
    const slotBookedBefore = dbBefore.slots.find((s) => s.id === "d1").booked;
    const dishReservedBefore = dbBefore.menuItems.find((m) => m.id === "m_d1").reserved;

    const createRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie(STUDENT_2),
        },
        body: JSON.stringify({ slotId: "d1", menuItemId: "m_d1" }),
      })
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const dbAfterBook = await getDb();
    assert.equal(dbAfterBook.slots.find((s) => s.id === "d1").booked, slotBookedBefore + 1);
    assert.equal(dbAfterBook.menuItems.find((m) => m.id === "m_d1").reserved, dishReservedBefore + 1);

    const delRes = await deleteReservation(
      new Request(`http://localhost/api/reservations/${created.id}`, {
        method: "DELETE",
        headers: { Cookie: studentCookie(STUDENT_2) },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(delRes.status, 200);
    const delData = await delRes.json();
    assert.equal(delData.success, true);
    assert.equal(delData.reservation.status, "cancelled");

    const dbAfterCancel = await getDb();
    assert.equal(dbAfterCancel.slots.find((s) => s.id === "d1").booked, slotBookedBefore);
    assert.equal(dbAfterCancel.menuItems.find((m) => m.id === "m_d1").reserved, dishReservedBefore);

    // Student can rebook the same meal after valid cancellation
    const rebookRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie(STUDENT_2),
        },
        body: JSON.stringify({ slotId: "d3", menuItemId: "m_d2" }),
      })
    );
    assert.equal(rebookRes.status, 201);
  });

  await t.test("legacy reservation without dish selection can still be opened and checked in", async () => {
    await resetDb();
    // Seed RES001 has no menuItemId / menuItemName
    const resFound = await getReservationById(
      new Request("http://localhost/api/reservations/RES001", {
        headers: { Cookie: studentCookie(DEMO_STUDENT) },
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(resFound.status, 200);
    const dataFound = await resFound.json();
    assert.equal(dataFound.id, "RES001");
    assert.equal(dataFound.menuItemId ?? null, null);

    // Staff can still check in legacy reservation without dish selection
    const checkInLegacy = await updateReservation(
      new Request("http://localhost/api/reservations/RES001", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(checkInLegacy.status, 200);
    assert.equal((await checkInLegacy.json()).status, "checked-in");

    const resNotFound = await getReservationById(
      new Request("http://localhost/api/reservations/NONEXISTENT999", {
        headers: { Cookie: STAFF_COOKIE },
      }),
      { params: Promise.resolve({ id: "NONEXISTENT999" }) }
    );
    assert.equal(resNotFound.status, 404);
  });

  await t.test("time boundaries (Europe/Istanbul): past slot rejected, exact endTime blocks cancel/check-in, checked-in cancel blocked", async () => {
    process.env.DORMDINE_NOW_ISO = "2026-12-10T09:00:00+03:00";
    await resetDb();
    const db = await getDb();
    const b4 = db.slots.find((s) => s.id === "b4"); // 08:30–09:00
    const bDish = db.menuItems.find((m) => m.id === "m_b1");
    const bookedBefore = b4.booked;
    const dishBefore = bDish.reserved;

    // 1. Booking past/ended slot at exact 09:00 endTime rejected with 400 (no quota mutation)
    const pastBookRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ slotId: "b4", menuItemId: "m_b1", date: "2026-12-10" }),
      })
    );
    assert.equal(pastBookRes.status, 400);
    assert.equal((await pastBookRes.json()).error, "This time slot has already ended");
    assert.equal((await getDb()).slots.find((s) => s.id === "b4").booked, bookedBefore);
    assert.equal((await getDb()).menuItems.find((m) => m.id === "m_b1").reserved, dishBefore);

    // 2. Book upcoming lunch slot l1 (11:30–12:00) at 11:59 -> cancel rejected at 12:00 boundary
    process.env.DORMDINE_NOW_ISO = "2026-12-10T11:59:00+03:00";
    const okBookRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_l1", date: "2026-12-10" }),
      })
    );
    assert.equal(okBookRes.status, 201);
    const created = await okBookRes.json();

    // Advance clock to exact endTime (12:00) -> cancel rejected with 400
    process.env.DORMDINE_NOW_ISO = "2026-12-10T12:00:00+03:00";
    const expiredCancel = await deleteReservation(
      new Request(`http://localhost/api/reservations/${created.id}`, {
        method: "DELETE",
        headers: { Cookie: studentCookie(STUDENT_1) },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(expiredCancel.status, 400);
    assert.equal(
      (await expiredCancel.json()).error,
      "Cannot cancel a reservation after its time slot has ended"
    );

    // 3. Rewind to 11:59 -> check in -> cancel checked-in rejected with 409
    process.env.DORMDINE_NOW_ISO = "2026-12-10T11:59:00+03:00";
    const ciRes = await updateReservation(
      new Request(`http://localhost/api/reservations/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(ciRes.status, 200);

    const cancelCheckedIn = await deleteReservation(
      new Request(`http://localhost/api/reservations/${created.id}`, {
        method: "DELETE",
        headers: { Cookie: studentCookie(STUDENT_1) },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(cancelCheckedIn.status, 409);
    assert.equal((await cancelCheckedIn.json()).error, "Cannot cancel a checked-in reservation");

    process.env.DORMDINE_NOW_ISO = "2026-12-10T06:30:00+03:00";
  });

  await t.test("slot management endpoints require signed staff session (401 unauth, 403 student, 201/200 staff)", async () => {
    await resetDb();

    const unauthCreate = await createSlot(
      new Request("http://localhost/api/slots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meal: "dinner", startTime: "19:30", endTime: "20:00", capacity: 20 }),
      })
    );
    assert.equal(unauthCreate.status, 401);

    const studentCreate = await createSlot(
      new Request("http://localhost/api/slots", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ meal: "dinner", startTime: "19:30", endTime: "20:00", capacity: 20 }),
      })
    );
    assert.equal(studentCreate.status, 403);

    const studentPatch = await updateSlot(
      new Request("http://localhost/api/slots/l1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: studentCookie(STUDENT_1) },
        body: JSON.stringify({ disabled: true }),
      }),
      { params: Promise.resolve({ id: "l1" }) }
    );
    assert.equal(studentPatch.status, 403);

    const studentDelete = await deleteSlot(
      new Request("http://localhost/api/slots/l1", {
        method: "DELETE",
        headers: { Cookie: studentCookie(STUDENT_1) },
      }),
      { params: Promise.resolve({ id: "l1" }) }
    );
    assert.equal(studentDelete.status, 403);

    // Forged legacy cookie must also fail with 401
    const forgedCreate = await createSlot(
      new Request("http://localhost/api/slots", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${STAFF_SESSION_COOKIE}=authenticated`,
        },
        body: JSON.stringify({ meal: "dinner", startTime: "19:30", endTime: "20:00", capacity: 20 }),
      })
    );
    assert.equal(forgedCreate.status, 401);

    // Signed staff cookie succeeds
    const staffCreate = await createSlot(
      new Request("http://localhost/api/slots", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ meal: "dinner", startTime: "19:30", endTime: "20:00", capacity: 20 }),
      })
    );
    assert.equal(staffCreate.status, 201);
    const createdSlot = await staffCreate.json();

    const staffDelete = await deleteSlot(
      new Request(`http://localhost/api/slots/${createdSlot.id}`, {
        method: "DELETE",
        headers: { Cookie: STAFF_COOKIE },
      }),
      { params: Promise.resolve({ id: createdSlot.id }) }
    );
    assert.equal(staffDelete.status, 200);
  });
});
