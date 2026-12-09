import test from "node:test";
import assert from "node:assert/strict";

// Configure test environment to connect to local test PostgreSQL database
process.env.DORMDINE_STORAGE = "postgres";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://localhost:5432/dormdine_test";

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

const STAFF_COOKIE = `${STAFF_SESSION_COOKIE}=authenticated`;

test("PostgreSQL M3 Integration: Auth, Ownership, Atomic Transactions & Concurrency", async (t) => {
  await t.test("initializes PostgreSQL schema and seeds tables", async () => {
    await resetDb();
    const db = await getDb();
    assert.ok(db.slots.length >= 12, "Should seed default slots in PostgreSQL");
    assert.ok(db.reservations.length >= 1, "Should seed default reservations in PostgreSQL");

    const pool = getPgPool();
    const res = await pool.query("SELECT COUNT(*)::int AS count FROM time_slots");
    assert.ok(res.rows[0].count >= 12);
  });

  await t.test("rejects unauthenticated (401) and staff-only (403) booking attempts on PostgreSQL", async () => {
    const unauthRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: "l1" }),
      })
    );
    assert.equal(unauthRes.status, 401);

    const staffOnlyRes = await createReservation(
      new Request("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ slotId: "l1" }),
      })
    );
    assert.equal(staffOnlyRes.status, 403);
  });

  await t.test(
    "25 concurrent authenticated reservation requests for 1 remaining spot: exactly 1 accepted, 24 rejected, capacity never exceeded",
    async () => {
      await resetDb();
      const pool = getPgPool();

      const testSlotId = "test_slot_c25";
      await pool.query("DELETE FROM reservations WHERE slot_id = $1", [testSlotId]);
      await pool.query("DELETE FROM time_slots WHERE id = $1", [testSlotId]);
      await pool.query(
        `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
         VALUES ($1, 'lunch', '12:00', '12:30', 30, 29, FALSE)`,
        [testSlotId]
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
            body: JSON.stringify({ slotId: testSlotId }),
          });
          const res = await createReservation(req);
          const body = await res.json();
          return { status: res.status, body };
        })
      );

      const accepted = results.filter((r) => r.status === 201);
      const rejected = results.filter((r) => r.status === 409);

      assert.equal(
        accepted.length,
        1,
        `Expected exactly 1 accepted reservation, but received ${accepted.length}`
      );
      assert.equal(
        rejected.length,
        24,
        `Expected exactly 24 rejected reservations, but received ${rejected.length}`
      );

      for (const rej of rejected) {
        assert.equal(rej.body.error, "Slot is full");
      }

      const slotQuery = await pool.query(
        "SELECT booked, capacity FROM time_slots WHERE id = $1",
        [testSlotId]
      );
      assert.equal(slotQuery.rows.length, 1);
      assert.equal(slotQuery.rows[0].booked, 30);
      assert.equal(slotQuery.rows[0].capacity, 30);

      const resCountQuery = await pool.query(
        "SELECT COUNT(*)::int AS count FROM reservations WHERE slot_id = $1",
        [testSlotId]
      );
      assert.equal(resCountQuery.rows[0].count, 1);
    }
  );

  await t.test(
    "concurrent same-student requests for the same meal across different slots: exactly 1 accepted, rest rejected with 409, zero quota leak",
    async () => {
      const pool = getPgPool();
      const slotA = "test_slot_dup_a";
      const slotB = "test_slot_dup_b";
      await pool.query("DELETE FROM reservations WHERE student_id = 'S20260001'");
      await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2)", [slotA, slotB]);
      await pool.query(
        `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
         VALUES ($1, 'dinner', '18:00', '18:30', 20, 0, FALSE),
                ($2, 'dinner', '18:30', '19:00', 20, 0, FALSE)`,
        [slotA, slotB]
      );

      const cookie = studentCookie("S20260001", "Ayse Demir");
      const targets = [slotA, slotB, slotA, slotB, slotA];

      const results = await Promise.all(
        targets.map(async (slotId) => {
          const res = await createReservation(
            new Request("http://localhost/api/reservations", {
              method: "POST",
              headers: { "Content-Type": "application/json", Cookie: cookie },
              body: JSON.stringify({ slotId }),
            })
          );
          return { status: res.status, body: await res.json() };
        })
      );

      const accepted = results.filter((r) => r.status === 201);
      const rejected = results.filter((r) => r.status === 409);

      assert.equal(accepted.length, 1, "Exactly 1 active dinner reservation must succeed");
      assert.equal(rejected.length, 4, "Remaining 4 concurrent dinner requests must fail with 409");
      for (const r of rejected) {
        assert.equal(r.body.error, "You already have a reservation for this meal");
      }

      const sumBooked = await pool.query(
        "SELECT SUM(booked)::int AS total FROM time_slots WHERE id IN ($1, $2)",
        [slotA, slotB]
      );
      assert.equal(sumBooked.rows[0].total, 1, "Total booked across both slots must be exactly 1");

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

      // Owner cancels and can immediately book dinner again
      const ownerDel = await deleteReservation(
        new Request(`http://localhost/api/reservations/${createdId}`, {
          method: "DELETE",
          headers: { Cookie: cookie },
        }),
        { params: Promise.resolve({ id: createdId }) }
      );
      assert.equal(ownerDel.status, 200);

      const rebook = await createReservation(
        new Request("http://localhost/api/reservations", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ slotId: slotB }),
        })
      );
      assert.equal(rebook.status, 201);

      // Clean up test slots
      await pool.query("DELETE FROM reservations WHERE slot_id IN ($1, $2)", [slotA, slotB]);
      await pool.query("DELETE FROM time_slots WHERE id IN ($1, $2)", [slotA, slotB]);
    }
  );

  await t.test("cancellation releases quota in PostgreSQL transaction and allows new booking", async () => {
    const pool = getPgPool();
    const testSlotId = "test_slot_c25";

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
    const deleteBody = await deleteRes.json();
    assert.equal(deleteBody.success, true);
    assert.equal(deleteBody.reservation.status, "cancelled");

    const slotCheck = await pool.query(
      "SELECT booked FROM time_slots WHERE id = $1",
      [testSlotId]
    );
    assert.equal(slotCheck.rows[0].booked, 29);

    const newStudentReq = new Request("http://localhost/api/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: studentCookie("STU_REOPEN_001", "Reopened Slot Student"),
      },
      body: JSON.stringify({ slotId: testSlotId }),
    });
    const newStudentRes = await createReservation(newStudentReq);
    assert.equal(newStudentRes.status, 201);
    const newStudentBody = await newStudentRes.json();
    assert.equal(newStudentBody.studentName, "Reopened Slot Student");

    const slotFinal = await pool.query(
      "SELECT booked FROM time_slots WHERE id = $1",
      [testSlotId]
    );
    assert.equal(slotFinal.rows[0].booked, 30);
  });

  await t.test("preserves data and state across simulated application restart", async () => {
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
    assert.equal(reopenedStudent.status, "active");
  });

  await t.test("staff check-in updates status to checked-in via PostgreSQL transaction", async () => {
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

    // Staff checks in successfully
    const patchReq = new Request(`http://localhost/api/reservations/${resId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: STAFF_COOKIE,
      },
      body: JSON.stringify({ status: "checked-in" }),
    });

    const patchRes = await updateReservation(patchReq, {
      params: Promise.resolve({ id: resId }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.status, "checked-in");

    const getRes = await getReservationById(
      new Request("http://localhost", { headers: { Cookie: STAFF_COOKIE } }),
      { params: Promise.resolve({ id: resId }) }
    );
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.id, resId);
    assert.equal(getBody.status, "checked-in");

    const dbCheck = await pool.query("SELECT status FROM reservations WHERE id = $1", [resId]);
    assert.equal(dbCheck.rows[0].status, "checked-in");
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
});
