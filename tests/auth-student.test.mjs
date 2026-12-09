import test from "node:test";
import assert from "node:assert/strict";

const { GET, POST, DELETE } = await import("../app/api/auth/student/route.ts");

function extractCookiePair(setCookieHeader) {
  assert.ok(setCookieHeader, "Expected Set-Cookie header");
  return setCookieHeader.split(";")[0];
}

test("Pre-defined student authentication API (/api/auth/student)", async (t) => {
  await t.test("rejects unknown/unregistered student ID with 401 (no open signup)", async () => {
    const req = new Request("http://localhost/api/auth/student", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId: "S99999999", password: "anypassword" }),
    });

    const res = await POST(req);
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  await t.test("rejects wrong password for pre-defined student account with 401", async () => {
    const req = new Request("http://localhost/api/auth/student", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId: "S20260001", password: "wrong-password" }),
    });

    const res = await POST(req);
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  await t.test("authenticates pre-defined student and sets HttpOnly signed session cookie", async () => {
    const req = new Request("http://localhost/api/auth/student", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId: "s20260001", password: "dorm2026!" }),
    });

    const res = await POST(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.student.studentId, "S20260001");
    assert.equal(data.student.studentName, "Ayse Demir");
    assert.equal(data.student.role, "student");

    const setCookie = res.headers.get("Set-Cookie");
    assert.ok(setCookie?.includes("dormdine_student_session="));
    assert.ok(setCookie?.includes("HttpOnly"));

    const cookiePair = extractCookiePair(setCookie);
    const sessionReq = new Request("http://localhost/api/auth/student", {
      headers: { Cookie: cookiePair },
    });
    const sessionRes = await GET(sessionReq);
    assert.equal(sessionRes.status, 200);
    const sessionData = await sessionRes.json();
    assert.equal(sessionData.authenticated, true);
    assert.equal(sessionData.student.studentId, "S20260001");
    assert.equal(sessionData.student.studentName, "Ayse Demir");
  });

  await t.test("rejects tampered student session cookie", async () => {
    const tamperedReq = new Request("http://localhost/api/auth/student", {
      headers: { Cookie: "dormdine_student_session=tampered.signature" },
    });
    const res = await GET(tamperedReq);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.authenticated, false);
    assert.equal(data.student, null);
  });

  await t.test("clears student session cookie on DELETE /api/auth/student", async () => {
    const res = await DELETE();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(res.headers.get("Set-Cookie")?.includes("Max-Age=0"));
  });
});
