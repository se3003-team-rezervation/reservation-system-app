import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

const testStoreDir = await fs.mkdtemp(path.join(os.tmpdir(), "dormdine-menu-test-"));
process.env.DORMDINE_STORAGE = "file";
process.env.DORM_DINE_STORE_PATH = path.join(testStoreDir, "test-dormdine.json");

const { resetDb } = await import("../lib/store.ts");
const {
  createStudentSessionToken,
  createStaffSessionToken,
  STUDENT_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
} = await import("../lib/auth.ts");
const { GET: getMenu, POST: createMenuItem } = await import("../app/api/menu/route.ts");
const { PATCH: updateMenuItem, DELETE: deleteMenuItem } = await import(
  "../app/api/menu/[id]/route.ts"
);

const STUDENT_COOKIE = `${STUDENT_SESSION_COOKIE}=${createStudentSessionToken({
  role: "student",
  studentId: "S20260001",
  studentName: "Ayse Demir",
})}`;
const STAFF_COOKIE = `${STAFF_SESSION_COOKIE}=${createStaffSessionToken()}`;

test("Staff Menu Management API (/api/menu & /api/menu/[id])", async (t) => {
  await t.test("rejects unauthenticated (401) and student-only (403) mutations", async () => {
    await resetDb();

    const unauthPost = await createMenuItem(
      new Request("http://localhost/api/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meal: "lunch", date: "2026-12-10", name: "Soup", quota: 10 }),
      })
    );
    assert.equal(unauthPost.status, 401);

    const studentPost = await createMenuItem(
      new Request("http://localhost/api/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STUDENT_COOKIE },
        body: JSON.stringify({ meal: "lunch", date: "2026-12-10", name: "Soup", quota: 10 }),
      })
    );
    assert.equal(studentPost.status, 403);

    const studentPatch = await updateMenuItem(
      new Request("http://localhost/api/menu/m_l1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STUDENT_COOKIE },
        body: JSON.stringify({ available: false }),
      }),
      { params: Promise.resolve({ id: "m_l1" }) }
    );
    assert.equal(studentPatch.status, 403);
  });

  await t.test("staff can add, edit, close for sale, and delete dishes by meal and date", async () => {
    await resetDb();
    const targetDate = "2026-12-25";

    const createRes = await createMenuItem(
      new Request("http://localhost/api/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({
          meal: "dinner",
          date: targetDate,
          name: "Roast Chicken & Potatoes",
          quota: 25,
        }),
      })
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.name, "Roast Chicken & Potatoes");
    assert.equal(created.quota, 25);
    assert.equal(created.reserved, 0);
    assert.equal(created.available, true);

    // Edit dish name and quota
    const patchRes = await updateMenuItem(
      new Request(`http://localhost/api/menu/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ name: "Herb Roast Chicken", quota: 30 }),
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.name, "Herb Roast Chicken");
    assert.equal(updated.quota, 30);

    // Close dish for sale -> hidden from student query, still visible with all=true
    const closeRes = await updateMenuItem(
      new Request(`http://localhost/api/menu/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({ available: false }),
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(closeRes.status, 200);
    assert.equal((await closeRes.json()).available, false);

    const studentList = await (
      await getMenu(new Request(`http://localhost/api/menu?meal=dinner&date=${targetDate}`))
    ).json();
    assert.equal(studentList.some((m) => m.id === created.id), false);

    const staffList = await (
      await getMenu(new Request(`http://localhost/api/menu?meal=dinner&date=${targetDate}&all=true`))
    ).json();
    assert.equal(staffList.some((m) => m.id === created.id && m.available === false), true);

    // Delete dish
    const delRes = await deleteMenuItem(
      new Request(`http://localhost/api/menu/${created.id}`, {
        method: "DELETE",
        headers: { Cookie: STAFF_COOKIE },
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(delRes.status, 200);
  });

  await t.test("recovers cleanly when global store cache lacks menuItems (legacy HMR state)", async () => {
    await resetDb();
    // Simulate a legacy in-memory singleton cached before menuItems existed
    delete globalThis.__dormDineDb.menuItems;

    const addRes = await createMenuItem(
      new Request("http://localhost/api/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: STAFF_COOKIE },
        body: JSON.stringify({
          meal: "breakfast",
          date: "2026-12-09",
          name: "grilled chicken",
          quota: 84,
        }),
      })
    );
    assert.equal(addRes.status, 201);
    const created = await addRes.json();
    assert.equal(created.name, "grilled chicken");
    assert.equal(created.quota, 84);

    const listRes = await getMenu(
      new Request("http://localhost/api/menu?meal=breakfast&date=2026-12-09")
    );
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.equal(list.some((m) => m.id === created.id && m.name === "grilled chicken"), true);
  });
});
