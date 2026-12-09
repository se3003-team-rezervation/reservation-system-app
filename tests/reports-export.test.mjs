import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Configure isolated store path for test
const testStoreDir = await fs.mkdtemp(path.join(os.tmpdir(), "dormdine-report-test-"));
process.env.DORMDINE_STORAGE = "file";
process.env.DORM_DINE_STORE_PATH = path.join(testStoreDir, "test-dormdine.json");

const { resetDb } = await import("../lib/store.ts");
const {
  createStaffSessionToken,
  createStudentSessionToken,
  STAFF_SESSION_COOKIE,
  STUDENT_SESSION_COOKIE,
} = await import("../lib/auth.ts");
const { GET: exportReports } = await import("../app/api/reports/export/route.ts");

const STAFF_COOKIE = `${STAFF_SESSION_COOKIE}=${createStaffSessionToken()}`;
const STUDENT_COOKIE = `${STUDENT_SESSION_COOKIE}=${createStudentSessionToken({
  role: "student",
  studentId: "S20260001",
  studentName: "Ayse Demir",
})}`;

test("Export daily attendance and slot utilization reports (CSV + Staff Auth)", async (t) => {
  await t.test("rejects unauthenticated (401) and student-only (403) requests", async () => {
    await resetDb();

    const unauthRes = await exportReports(
      new Request("http://localhost/api/reports/export?type=attendance")
    );
    assert.equal(unauthRes.status, 401);

    const studentRes = await exportReports(
      new Request("http://localhost/api/reports/export?type=attendance", {
        headers: { Cookie: STUDENT_COOKIE },
      })
    );
    assert.equal(studentRes.status, 403);
  });

  await t.test("exports attendance report as CSV with correct headers and rows for staff", async () => {
    await resetDb();
    const req = new Request("http://localhost/api/reports/export?type=attendance", {
      headers: { Cookie: STAFF_COOKIE },
    });
    const res = await exportReports(req);

    assert.equal(res.status, 200);
    assert.ok(res.headers.get("Content-Type")?.includes("text/csv"));
    assert.ok(res.headers.get("Content-Disposition")?.includes("dormdine-attendance-report-"));

    const csv = await res.text();
    const lines = csv.split("\n");
    assert.ok(lines.length >= 2);

    assert.equal(
      lines[0],
      "Reservation ID,Student Name,Student ID,Meal,Date,Slot Time,Dish,Status,Created At"
    );

    assert.ok(lines[1].includes("RES001"));
    assert.ok(lines[1].includes("Demo Student"));
  });

  await t.test("exports slot utilization report as CSV with capacity and rates for staff", async () => {
    await resetDb();
    const req = new Request("http://localhost/api/reports/export?type=slots", {
      headers: { Cookie: STAFF_COOKIE },
    });
    const res = await exportReports(req);

    assert.equal(res.status, 200);
    assert.ok(res.headers.get("Content-Type")?.includes("text/csv"));
    assert.ok(res.headers.get("Content-Disposition")?.includes("dormdine-slot-utilization-"));

    const csv = await res.text();
    const lines = csv.split("\n");
    assert.ok(lines.length >= 5);

    assert.equal(
      lines[0],
      "Slot ID,Meal,Start Time,End Time,Capacity,Booked,Occupancy Rate,Status"
    );

    assert.ok(lines[1].includes("BREAKFAST") || lines[1].includes("LUNCH"));
    assert.ok(lines[1].includes("%"));
  });
});
