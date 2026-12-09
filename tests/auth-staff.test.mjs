import test from "node:test";
import assert from "node:assert/strict";

const { GET, POST, DELETE } = await import("../app/api/auth/staff/route.ts");
const { createStaffSessionToken, STAFF_SESSION_COOKIE } = await import(
  "../lib/auth.ts"
);

test("Role-based authentication - Signed Staff Session & Production Guards", async (t) => {
  await t.test("rejects incorrect PIN with 401", async () => {
    const req = new Request("http://localhost/api/auth/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "wrong-pin-9999" }),
    });

    const res = await POST(req);
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.error.includes("Invalid staff PIN"));
  });

  await t.test("authenticates with default dev PIN 1234 and issues a signed HttpOnly cookie (not static 'authenticated')", async () => {
    const req = new Request("http://localhost/api/auth/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "1234" }),
    });

    const res = await POST(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);

    const setCookie = res.headers.get("Set-Cookie") || "";
    assert.ok(setCookie.includes(`${STAFF_SESSION_COOKIE}=`));
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(
      !setCookie.includes(`${STAFF_SESSION_COOKIE}=authenticated`),
      "Staff session cookie must be a signed token, never static 'authenticated'"
    );

    // Extract cookie value and verify GET /api/auth/staff accepts it
    const cookiePair = setCookie.split(";")[0];
    const verifyRes = await GET(
      new Request("http://localhost/api/auth/staff", {
        headers: { Cookie: cookiePair },
      })
    );
    const verifyData = await verifyRes.json();
    assert.equal(verifyData.authenticated, true);
  });

  await t.test("authenticates with custom process.env.STAFF_PIN", async () => {
    const prevPin = process.env.STAFF_PIN;
    process.env.STAFF_PIN = "8888";
    try {
      const req = new Request("http://localhost/api/auth/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: "8888" }),
      });

      const res = await POST(req);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
    } finally {
      if (prevPin === undefined) delete process.env.STAFF_PIN;
      else process.env.STAFF_PIN = prevPin;
    }
  });

  await t.test("rejects unauthenticated, static 'authenticated', and tampered staff cookies", async () => {
    const unauthRes = await GET(new Request("http://localhost/api/auth/staff"));
    assert.equal((await unauthRes.json()).authenticated, false);

    // Legacy static cookie must be rejected
    const staticRes = await GET(
      new Request("http://localhost/api/auth/staff", {
        headers: { Cookie: `${STAFF_SESSION_COOKIE}=authenticated` },
      })
    );
    assert.equal((await staticRes.json()).authenticated, false);

    // Tampered signed token must be rejected
    const validToken = createStaffSessionToken();
    const tamperedToken = `${validToken.slice(0, -4)}AAAA`;
    const tamperedRes = await GET(
      new Request("http://localhost/api/auth/staff", {
        headers: { Cookie: `${STAFF_SESSION_COOKIE}=${tamperedToken}` },
      })
    );
    assert.equal((await tamperedRes.json()).authenticated, false);
  });

  await t.test("blocks default PIN (1234) and dev SESSION_SECRET in NODE_ENV=production", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevPin = process.env.STAFF_PIN;
    const prevSecret = process.env.SESSION_SECRET;

    try {
      process.env.NODE_ENV = "production";
      delete process.env.STAFF_PIN;
      delete process.env.SESSION_SECRET;

      const missingRes = await POST(
        new Request("http://localhost/api/auth/staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: "1234" }),
        })
      );
      assert.equal(missingRes.status, 503);

      // Explicit default PIN 1234 must still be blocked in production
      process.env.STAFF_PIN = "1234";
      process.env.SESSION_SECRET = "strong-production-secret-2026-abcdef";
      const defaultPinRes = await POST(
        new Request("http://localhost/api/auth/staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: "1234" }),
        })
      );
      assert.equal(defaultPinRes.status, 503);

      // Non-default PIN + strong secret succeeds in production
      process.env.STAFF_PIN = "9471";
      const validProdRes = await POST(
        new Request("http://localhost/api/auth/staff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: "9471" }),
        })
      );
      assert.equal(validProdRes.status, 200);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevPin === undefined) delete process.env.STAFF_PIN;
      else process.env.STAFF_PIN = prevPin;
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
    }
  });

  await t.test("clears session on DELETE /api/auth/staff", async () => {
    const res = await DELETE(new Request("http://localhost/api/auth/staff", { method: "DELETE" }));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(res.headers.get("Set-Cookie")?.includes("Max-Age=0"));
  });
});
