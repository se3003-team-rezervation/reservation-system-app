import test from "node:test";
import assert from "node:assert/strict";

// Configure test environment to connect to local test PostgreSQL database
process.env.DORMDINE_STORAGE = "postgres";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";
process.env.DORMDINE_ALLOW_TEST_CLOCK = "1";
process.env.DORMDINE_NOW_ISO = "2026-12-10T06:30:00+03:00";

// Register 25 test student accounts + reopen test student as pre-defined accounts for concurrency verification
const concurrentTestAccounts = Array.from({ length: 25 }, (_, i) => ({
  studentId: `STU_CONCUR_${String(i + 1).padStart(3, "0")}`,
  studentName: `Concurrent Student ${i + 1}`,
  password: "test-password",
}));
concurrentTestAccounts.push({
  studentId: "STU_REOPEN_001",
  studentName: "Reopened Slot Student",
  password: "test-password",
});
process.env.DORMDINE_STUDENT_ACCOUNTS_JSON = JSON.stringify(concurrentTestAccounts);

const {
  getDb,
  resetDb,
  closePgPool,
  getPgPool,
} = await import("../lib/store.ts");

const {
  createStudentSessionToken,
  createStaffSessionToken,
  STUDENT_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
} = await import("../lib/auth.ts");

const { POST: createReservation, GET: getReservations } = await import(
  "../app/api/reservations/route.ts"
);
const {
  GET: getReservationById,
  PATCH: updateReservation,
  DELETE: deleteReservation,
} = await import("../app/api/reservations/[id]/route.ts");
const { GET: getSlots } = await import("../app/api/slots/route.ts");

function studentCookie(studentId, studentName) {
  const token = createStudentSessionToken({
    role: "student",
    studentId,
    studentName,
  });
  return `${STUDENT_SESSION_COOKIE}=${token}`;
}

const STAFF_COOKIE = `${STAFF_SESSION_COOKIE}=${createStaffSessionToken()}`;
const TODAY = "2026-12-10";

test("PostgreSQL M3 Integration: Auth, Ownership, Dish Quotas, Atomic Transactions & Concurrency", async (t) => {
  await t.test("initializes PostgreSQL schema and seeds slots, menus, and reservations", async () => {
    await resetDb();
    const db = await getDb();
    assert.ok(db.slots.length >= 12, "Should seed default slots in PostgreSQL");
    assert.ok(db.menuItems.length >= 9, "Should seed default menu items in PostgreSQL");
    assert.ok(db.reservations.length >= 1, "Should seed default reservations in PostgreSQL");

    const pool = getPgPool();
    const res = await pool.query("SELECT COUNT(*)::int AS count FROM time_slots");
    assert.ok(res.rows[0].count >= 12);
    const menuRes = await pool.query("SELECT COUNT(*)::int AS count FROM menu_items");
    assert.ok(menuRes.rows[0].count >= 9);
  });

  await t.test("rejects unauthenticated (401) and staff-only (403) booking attempts on PostgreSQL", async () => {
    const unauthRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_l1" }),
      })
    );
    assert.equal(unauthRes.status, 401);

    const staffOnlyRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ slotId: "l1", menuItemId: "m_l1" }),
      })
    );
    assert.equal(staffOnlyRes.status, 403);
  });

  await t.test(
    "25 concurrent authenticated reservation requests for 1 remaining spot: exactly 1 accepted, 24 rejected, capacity and dish quota synced",
    async () => {
      await resetDb();
      const pool = getPgPool();

      const testSlotId = "test_slot_c25";
      const testDishId = "test_dish_c25";
      await pool.query("DELETE FROM reservations WHERE slot_id = $1", [testSlotId]);
      await pool.query("DELETE FROM time_slots WHERE id = $1", [testSlotId]);
      await pool.query("DELETE FROM menu_items WHERE id = $1", [testDishId]);
      await pool.query(
        `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
         VALUES ($1, 'lunch', '12:00', '12:30', 30, 29, FALSE)`,
        [testSlotId]
      );
      await pool.query(
        `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
         VALUES ($1, 'lunch', $2, 'Concurrency Lunch Dish', 50, 0, TRUE)`,
        [testDishId, TODAY]
      );

      const students = Array.from({ length: 25 }, (_, i) => ({
        studentName: `Concurrent Student ${i + 1}`,
        studentId: `STU_CONCUR_${String(i + 1).padStart(3, "0")}`,
      }));

      const results = await Promise.all(
        students.map(async (student) => {
          const req = new Request("http://localhost/api/reservations", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Cookie: studentCookie(student.studentId, student.studentName),
            },
            body: JSON.stringify({ slotId: testSlotId, menuItemId: testDishId }),
          });
          const res = await createReservation(req);
          const body = await res.json();
          return { status: res.status, body };
        })
      );

      const accepted = results.filter((r) => r.status === 201);
      const rejected = results.filter((r) => r.status === 409);

      assert.equal(accepted.length, 1);
      assert.equal(rejected.length, 24);

      for (const rej of rejected) {
        assert.equal(rej.body.error, "Slot is full");
      }

      const slotQuery = await pool.query(
        "SELECT booked, capacity FROM time_slots WHERE id = $1",
        [testSlotId]
      );
      assert.equal(slotQuery.rows[0].booked, 30);
      assert.equal(slotQuery.rows[0].capacity, 30);

      // Dish reserved must be exactly 1 (never 25!)
      const dishQuery = await pool.query(
        "SELECT reserved FROM menu_items WHERE id = $1",
        [testDishId]
      );
      assert.equal(dishQuery.rows[0].reserved, 1);
    }
  );

  await t.test(
    "two concurrent requests for the LAST remaining dish portion: exactly 1 accepted, 1 rejected (409), neither slot nor dish quota leaked",
    async () => {
      const pool = getPgPool();
      const slotId = "test_slot_last_portion";
      const dishId = "test_dish_last_portion";
      const soldOutDishId = "test_dish_sold_out";

      await pool.query("DELETE FROM reservations WHERE slot_id = $1 OR student_id IN ('S20260003', 'S20260004')", [slotId]);
      await pool.query("DELETE FROM time_slots WHERE id = $1", [slotId]);
      await pool.query("DELETE FROM menu_items WHERE id IN ($1, $2)", [dishId, soldOutDishId]);

      await pool.query(
        `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
         VALUES ($1, 'breakfast', '08:00', '08:30', 20, 0, FALSE)`,
        [slotId]
      );
      await pool.query(
        `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
         VALUES ($1, 'breakfast', $2, 'Last Portion Omelette', 5, 4, TRUE),
                ($3, 'breakfast', $2, 'Sold Out Pancakes', 3, 3, TRUE)`,
        [dishId, TODAY, soldOutDishId]
      );

      // 1. Sold-out dish must be rejected with 409 without touching slot booked count
      const soldOutAttempt = await createReservation(
        new Request("http://localhost/api/reservations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: studentCookie("S20260003", "Zeynep Arslan"),
          },
          body: JSON.stringify({ slotId, menuItemId: soldOutDishId }),
        })
      );
      assert.equal(soldOutAttempt.status, 409);
      assert.equal((await soldOutAttempt.json()).error, "Selected dish is sold out");
      const slotAfterSoldOut = await pool.query("SELECT booked FROM time_slots WHERE id = $1", [slotId]);
      assert.equal(slotAfterSoldOut.rows[0].booked, 0);

      // 2. Two students simultaneously compete for the LAST remaining portion (4/5 -> 5/5)
      const [resA, resB] = await Promise.all([
        createReservation(
          new Request("http://localhost/api/reservations", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Cookie: studentCookie("S20260003", "Zeynep Arslan"),
            },
            body: JSON.stringify({ slotId, menuItemId: dishId }),
          })
        ).then(async (r) => ({ status: r.status, body: await r.json() })),
        createReservation(
          new Request("http://localhost/api/reservations", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Cookie: studentCookie("S20260004", "Can Yilmaz"),
            },
            body: JSON.stringify({ slotId, menuItemId: dishId }),
          })
        ).then(async (r) => ({ status: r.status, body: await r.json() })),
      ]);

      const results = [resA, resB];
      const accepted = results.filter((r) => r.status === 201);
      const rejected = results.filter((r) => r.status === 409);

      assert.equal(accepted.length, 1, "Exactly 1 student must get the last portion");
      assert.equal(rejected.length, 1, "Second student must be rejected with 409");
      assert.equal(rejected[0].body.error, "Selected dish is sold out");

      // Verify DB state: dish reserved === 5 (quota) and slot booked === 1 (NOT 2!)
      const dishState = await pool.query("SELECT quota, reserved FROM menu_items WHERE id = $1", [dishId]);
      assert.equal(dishState.rows[0].reserved, 5);
      assert.equal(dishState.rows[0].quota, 5);

      const slotState = await pool.query("SELECT booked FROM time_slots WHERE id = $1", [slotId]);
      assert.equal(slotState.rows[0].booked, 1);

      // 3. Winner cancels -> BOTH slot capacity AND dish portion quota are released atomically
      const winner = accepted[0].body;
      const cancelRes = await deleteReservation(
        new Request(`http://localhost/api/reservations/${winner.id}`, {
          method: "DELETE",
          headers: { Cookie: studentCookie(winner.studentId, winner.studentName) },
        }),
        { params: Promise.resolve({ id: winner.id }) }
      );
      assert.equal(cancelRes.status, 200);

      const dishAfterCancel = await pool.query("SELECT reserved FROM menu_items WHERE id = $1", [dishId]);
      assert.equal(dishAfterCancel.rows[0].reserved, 4);
      const slotAfterCancel = await pool.query("SELECT booked FROM time_slots WHERE id = $1", [slotId]);
      assert.equal(slotAfterCancel.rows[0].booked, 0);

      // Clean up test rows
      await pool.query("DELETE FROM reservations WHERE slot_id = $1", [slotId]);
      await pool.query("DELETE FROM time_slots WHERE id = $1", [slotId]);
      await pool.query("DELETE FROM menu_items WHERE id IN ($1, $2)", [dishId, soldOutDishId]);
    }
  );

  await t.test(
    "concurrent same-student requests for the same meal across different slots: exactly 1 accepted, rest rejected with 409, zero quota leak",
    async () => {
      const pool = getPgPool();
      const slotA = "test_slot_dup_a";
      const slotB = "test_slot_dup_b";
      const dishId = "test_dish_dup_dinner";
      await pool.query("DELETE FROM reservations WHERE student_id = 'S20260001'");
      await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2)", [slotA, slotB]);
      await pool.query("DELETE FROM menu_items WHERE id = $1", [dishId]);
      await pool.query(
        `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
         VALUES ($1, 'dinner', '18:00', '18:30', 20, 0, FALSE),
                ($2, 'dinner', '18:30', '19:00', 20, 0, FALSE)`,
        [slotA, slotB]
      );
      await pool.query(
        `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
         VALUES ($1, 'dinner', $2, 'Dinner Test Stew', 20, 0, TRUE)`,
        [dishId, TODAY]
      );

      const cookie = studentCookie("S20260001", "Ayse Demir");
      const targets = [slotA, slotB, slotA, slotB, slotA];

      const results = await Promise.all(
        targets.map(async (slotId) => {
          const res = await createReservation(
            new Request("http://localhost/api/reservations", {
              method: "POST",
              headers: { "Content-Type": "application/json", Cookie: cookie },
              body: JSON.stringify({ slotId, menuItemId: dishId }),
            })
          );
          return { status: res.status, body: await res.json() };
        })
      );

      const accepted = results.filter((r) => r.status === 201);
      const rejected = results.filter((r) => r.status === 409);

      assert.equal(accepted.length, 1);
      assert.equal(rejected.length, 4);
      for (const r of rejected) {
        assert.equal(r.body.error, "You already have a reservation for this meal");
      }

      const sumBooked = await pool.query(
        "SELECT SUM(booked)::int AS total FROM time_slots WHERE id IN ($1, $2)",
        [slotA, slotB]
      );
      assert.equal(sumBooked.rows[0].total, 1);

      const dishReserved = await pool.query("SELECT reserved FROM menu_items WHERE id = $1", [dishId]);
      assert.equal(dishReserved.rows[0].reserved, 1);

      // Another student cannot access or cancel S20260001's reservation
      const createdId = accepted[0].body.id;
      const otherCookie = studentCookie("S20260002", "Mehmet Kaya");
      const otherGet = await getReservationById(
        new Request(`http://localhost/api/reservations/${createdId}`, {
          headers: { Cookie: otherCookie },
        }),
        { params: Promise.resolve({ id: createdId }) }
      );
      assert.equal(otherGet.status, 403);

      const otherDel = await deleteReservation(
        new Request(`http://localhost/api/reservations/${createdId}`, {
          method: "DELETE",
          headers: { Cookie: otherCookie },
        }),
        { params: Promise.resolve({ id: createdId }) }
      );
      assert.equal(otherDel.status, 403);

      // Owner cancels -> both slot and dish quota released -> can rebook
      const ownerDel = await deleteReservation(
        new Request(`http://localhost/api/reservations/${createdId}`, {
          method: "DELETE",
          headers: { Cookie: cookie },
        }),
        { params: Promise.resolve({ id: createdId }) }
      );
      assert.equal(ownerDel.status, 200);

      const dishZero = await pool.query("SELECT reserved FROM menu_items WHERE id = $1", [dishId]);
      assert.equal(dishZero.rows[0].reserved, 0);

      const rebook = await createReservation(
        new Request("http://localhost/api/reservations", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ slotId: slotB, menuItemId: dishId }),
        })
      );
      assert.equal(rebook.status, 201);

      await pool.query("DELETE FROM reservations WHERE slot_id IN ($1, $2)", [slotA, slotB]);
      await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2)", [slotA, slotB]);
      await pool.query("DELETE FROM menu_items WHERE id = $1", [dishId]);
    }
  );

  await t.test("cancellation releases both slot capacity and dish quota in PostgreSQL and allows new booking", async () => {
    const pool = getPgPool();
    const testSlotId = "test_slot_c25";
    const testDishId = "test_dish_c25";

    const findRes = await pool.query(
      "SELECT id, student_id, student_name FROM reservations WHERE slot_id = $1 AND status = 'active'",
      [testSlotId]
    );
    assert.equal(findRes.rows.length, 1);
    const { id: reservationId, student_id: ownerId, student_name: ownerName } = findRes.rows[0];

    const deleteReq = new Request(`http://localhost/api/reservations/${reservationId}`, {
      method: "DELETE",
      headers: { Cookie: studentCookie(ownerId, ownerName) },
    });
    const deleteRes = await deleteReservation(deleteReq, {
      params: Promise.resolve({ id: reservationId }),
    });
    assert.equal(deleteRes.status, 200);

    const slotCheck = await pool.query("SELECT booked FROM time_slots WHERE id = $1", [testSlotId]);
    assert.equal(slotCheck.rows[0].booked, 29);

    const dishCheck = await pool.query("SELECT reserved FROM menu_items WHERE id = $1", [testDishId]);
    assert.equal(dishCheck.rows[0].reserved, 0);

    const newStudentReq = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie("STU_REOPEN_001", "Reopened Slot Student"),
      },
      body: JSON.stringify({ slotId: testSlotId, menuItemId: testDishId }),
    });
    const newStudentRes = await createReservation(newStudentReq);
    assert.equal(newStudentRes.status, 201);
    const newStudentBody = await newStudentRes.json();
    assert.equal(newStudentBody.studentName, "Reopened Slot Student");
    assert.equal(newStudentBody.menuItemId, testDishId);

    const slotFinal = await pool.query("SELECT booked FROM time_slots WHERE id = $1", [testSlotId]);
    assert.equal(slotFinal.rows[0].booked, 30);
    const dishFinal = await pool.query("SELECT reserved FROM menu_items WHERE id = $1", [testDishId]);
    assert.equal(dishFinal.rows[0].reserved, 1);
  });

  await t.test("preserves data and dish selection across simulated application restart", async () => {
    await closePgPool();

    const listRes = await getReservations(
      new Request("http://localhost/api/reservations", {
        headers: { Cookie: STAFF_COOKIE },
      })
    );
    assert.equal(listRes.status, 200);
    const reservations = await listRes.json();

    const reopenedStudent = reservations.find((r) => r.studentId === "STU_REOPEN_001");
    assert.ok(reopenedStudent, "Reservation must persist after application restart");
    assert.equal(reopenedStudent.studentName, "Reopened Slot Student");
    assert.equal(reopenedStudent.menuItemId, "test_dish_c25");
    assert.equal(reopenedStudent.menuItemName, "Concurrency Lunch Dish");
    assert.equal(reopenedStudent.status, "active");
  });

  await t.test("staff check-in works for both dish-selected and legacy reservations (without dish)", async () => {
    const pool = getPgPool();
    const findRes = await pool.query(
      "SELECT id FROM reservations WHERE student_id = 'STU_REOPEN_001'"
    );
    assert.equal(findRes.rows.length, 1);
    const resId = findRes.rows[0].id;

    // Student cannot check themselves in
    const studentAttempt = await updateReservation(
      new Request(`http://localhost/api/reservations/${resId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie("STU_REOPEN_001", "Reopened Slot Student"),
        },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: resId }) }
    );
    assert.equal(studentAttempt.status, 403);

    // Staff checks in reservation with selected dish
    const patchRes = await updateReservation(
      new Request(`http://localhost/api/reservations/${resId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: resId }) }
    );
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.status, "checked-in");
    assert.equal(patchBody.menuItemName, "Concurrency Lunch Dish");

    // Legacy reservation RES001 (menu_item_id IS NULL) can be opened by owner & checked in by staff
    const legacyGet = await getReservationById(
      new Request("http://localhost/api/reservations/RES001", {
        headers: { Cookie: studentCookie("S12345", "Demo Student") },
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(legacyGet.status, 200);
    const legacyData = await legacyGet.json();
    assert.equal(legacyData.menuItemId, null);

    const legacyCheckIn = await updateReservation(
      new Request("http://localhost/api/reservations/RES001", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: "RES001" }) }
    );
    assert.equal(legacyCheckIn.status, 200);
    assert.equal((await legacyCheckIn.json()).status, "checked-in");
  });

  await t.test("slot overview and occupancy query matches PostgreSQL data", async () => {
    const slotsReq = new Request("http://localhost/api/slots?all=true");
    const slotsRes = await getSlots(slotsReq);
    assert.equal(slotsRes.status, 200);
    const slots = await slotsRes.json();
    assert.ok(Array.isArray(slots));

    const testSlot = slots.find((s) => s.id === "test_slot_c25");
    assert.ok(testSlot);
    assert.equal(testSlot.booked, 30);
    assert.equal(testSlot.capacity, 30);
  });

  await t.test("PostgreSQL rejects past-slot booking, expired cancellation, and expired check-in", async () => {
    const pool = getPgPool();
    process.env.DORMDINE_NOW_ISO = "2026-12-10T10:00:00+03:00";

    // Breakfast slot b1 (07:00–07:30) has already ended at 10:00 Istanbul time
    const b1Before = (await pool.query("SELECT booked FROM time_slots WHERE id = 'b1'")).rows[0].booked;
    const pastRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: studentCookie("S20260004", "Can Yilmaz"),
        },
        body: JSON.stringify({ slotId: "b1", menuItemId: "m_b1", date: TODAY }),
      })
    );
    assert.equal(pastRes.status, 400);
    assert.equal((await pastRes.json()).error, "This time slot has already ended");
    const b1After = (await pool.query("SELECT booked FROM time_slots WHERE id = 'b1'")).rows[0].booked;
    assert.equal(b1After, b1Before);

    // Insert an expired active reservation for b1 and verify cancel & check-in are rejected
    await pool.query(
      `INSERT INTO reservations (id, student_name, student_id, slot_id, meal, start_time, end_time, date, status)
       VALUES ('RESPGEXP1', 'Can Yilmaz', 'S20260004', 'b1', 'breakfast', '07:00', '07:30', $1, 'active')
       ON CONFLICT (id) DO NOTHING`,
      [TODAY]
    );

    const expCancel = await deleteReservation(
      new Request("http://localhost/api/reservations/RESPGEXP1", {
        method: "DELETE",
        headers: { Cookie: studentCookie("S20260004", "Can Yilmaz") },
      }),
      { params: Promise.resolve({ id: "RESPGEXP1" }) }
    );
    assert.equal(expCancel.status, 400);
    assert.equal(
      (await expCancel.json()).error,
      "Cannot cancel a reservation after its time slot has ended"
    );

    const expCheckIn = await updateReservation(
      new Request("http://localhost/api/reservations/RESPGEXP1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ status: "checked-in" }),
      }),
      { params: Promise.resolve({ id: "RESPGEXP1" }) }
    );
    assert.equal(expCheckIn.status, 400);
    assert.equal((await expCheckIn.json()).error, "Cannot check in an expired reservation");

    await pool.query("DELETE FROM reservations WHERE id = 'RESPGEXP1'");
    process.env.DORMDINE_NOW_ISO = "2026-12-10T06:30:00+03:00";
  });
});
