import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Configure isolated store path for test
const testStoreDir = await fs.mkdtemp(path.join(os.tmpdir(), "dormdine-api-test-"));
process.env.DORMDINE_STORAGE = "file";
process.env.DORM_DINE_STORE_PATH = path.join(testStoreDir, "test-dormdine.json");

const { getDb, saveDb, resetDb } = await import("../lib/store.ts");
const { createStudentSessionToken, STUDENT_SESSION_COOKIE, STAFF_SESSION_COOKIE } =
  await import("../lib/auth.ts");
const { GET: getReservations, POST: createReservation } = await import(
  "../app/api/reservations/route.ts"
);
const {
  GET: getReservationById,
  PATCH: updateReservation,
  DELETE: deleteReservation,
} = await import("../app/api/reservations/[id]/route.ts");

const STUDENT_1 = { role: "student", studentId: "S20260001", studentName: "Ayse Demir" };
const STUDENT_2 = { role: "student", studentId: "S20260002", studentName: "Mehmet Kaya" };
const DEMO_STUDENT = { role: "student", studentId: "S12345", studentName: "Demo Student" };

function studentCookie(student) {
  return `${STUDENT_SESSION_COOKIE}=${createStudentSessionToken(student)}`;
}

const STAFF_COOKIE = `${STAFF_SESSION_COOKIE}=authenticated`;

test("Unit & Integration tests for /api/reservations routes (Auth, Ownership & Quotas)", async (t) => {
  await t.test("unauthenticated requests are rejected with 401", async () => {
    await resetDb();

    const getRes = await getReservations(new Request("http://localhost/api/reservations"));
    assert.equal(getRes.status, 401);

    const postRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: "l1", studentName: "Anon", studentId: "S0000" }),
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
        body: JSON.stringify({ slotId: "l1" }),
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

    // STUDENT_1 has no reservations yet; must NOT see RES001 belonging to S12345
    const studentRes = await getReservations(
      new Request("http://localhost/api/reservations", {
        headers: { Cookie: studentCookie(STUDENT_1) },
      })
    );
    assert.equal(studentRes.status, 200);
    const studentData = await studentRes.json();
    assert.equal(studentData.length, 0);
  });

  await t.test("POST /api/reservations rejects missing slotId with 400", async () => {
    await resetDb();
    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({}),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 400);
  });

  await t.test("POST /api/reservations returns 404 when slot does not exist", async () => {
    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: "nonexistent-slot-id" }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.error, "Slot not found");
  });

  await t.test("POST /api/reservations rejects disabled slot with 400", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots[0];
    slot.disabled = true;
    await saveDb();

    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: slot.id }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error, "This slot is currently disabled");
  });

  await t.test("POST /api/reservations rejects overbooking when slot is full with 409", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots.find((s) => s.id === "b3");
    assert.ok(slot);
    slot.booked = slot.capacity;
    await saveDb();

    const req = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: slot.id }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 409);
    const data = await res.json();
    assert.equal(data.error, "Slot is full");
  });

  await t.test("POST /api/reservations derives owner strictly from server session (ignores spoofed body)", async () => {
    await resetDb();
    const db = await getDb();
    const slot = db.slots.find((s) => s.id === "l1");
    assert.ok(slot);
    slot.disabled = false;
    const initialBooked = slot.booked;
    await saveDb();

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
      }),
    });

    const res = await createReservation(req);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.studentName, STUDENT_1.studentName);
    assert.equal(data.studentId, STUDENT_1.studentId);
    assert.equal(data.status, "active");
    assert.ok(data.id.startsWith("RES"));

    const updatedDb = await getDb();
    const updatedSlot = updatedDb.slots.find((s) => s.id === "l1");
    assert.equal(updatedSlot.booked, initialBooked + 1);
  });

  await t.test("POST /api/reservations rejects second active reservation for same student/meal with 409", async () => {
    const reqDuplicate = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie(STUDENT_1),
      },
      body: JSON.stringify({ slotId: "l2" }),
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

    // STUDENT_2 tries to read STUDENT_1's reservation
    const getOther = await getReservationById(
      new Request(`http://localhost/api/reservations/${s1Res.id}`, {
        headers: { Cookie: studentCookie(STUDENT_2) },
      }),
      { params: Promise.resolve({ id: s1Res.id }) }
    );
    assert.equal(getOther.status, 403);

    // STUDENT_2 tries to cancel STUDENT_1's reservation
    const delOther = await deleteReservation(
      new Request(`http://localhost/api/reservations/${s1Res.id}`, {
        method: "DELETE",
        headers: { Cookie: studentCookie(STUDENT_2) },
      }),
      { params: Promise.resolve({ id: s1Res.id }) }
    );
    assert.equal(delOther.status, 403);

    // Owner STUDENT_1 CAN read their own reservation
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

    // Student cannot check in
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

    // Staff checks in successfully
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

    // Second check-in attempt returns 409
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

  await t.test("owner can cancel reservation, release quota, and rebook the same meal", async () => {
    await resetDb();
    const createRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie(STUDENT_2),
        },
        body: JSON.stringify({ slotId: "d1" }),
      })
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const dbAfterBook = await getDb();
    const bookedAfterCreate = dbAfterBook.slots.find((s) => s.id === "d1").booked;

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
    assert.equal(dbAfterCancel.slots.find((s) => s.id === "d1").booked, bookedAfterCreate - 1);

    // Student can rebook the same meal after valid cancellation
    const rebookRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie(STUDENT_2),
        },
        body: JSON.stringify({ slotId: "d3" }),
      })
    );
    assert.equal(rebookRes.status, 201);
  });

  await t.test("GET /api/reservations/[id] returns owner reservation or 404", async () => {
    await resetDb();
    const resFound = await getReservationById(
      new Request("http://localhost/api/reservations/RES001", {
        headers: { Cookie: studentCookie(DEMO_STUDENT) },
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(resFound.status, 200);
    const dataFound = await resFound.json();
    assert.equal(dataFound.id, "RES001");

    const resNotFound = await getReservationById(
      new Request("http://localhost/api/reservations/NONEXISTENT999", {
        headers: { Cookie: STAFF_COOKIE },
      }),
      { params: Promise.resolve({ id: "NONEXISTENT999" }) }
    );
    assert.equal(resNotFound.status, 404);
  });
});
