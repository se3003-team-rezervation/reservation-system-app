import type { NextRequest } from "next/server";
import {
  buildClearStaffSessionCookieHeader,
  buildStaffSessionCookieHeader,
  getAuthSession,
  getSessionSecretError,
  getStaffPinConfigError,
  verifyStaffPin,
} from "../../../../lib/auth.ts";

export async function GET(request: NextRequest) {
  const { isStaff } = getAuthSession(request);
  return Response.json({
    authenticated: isStaff,
  });
}

export async function POST(request: NextRequest) {
  const configError = getStaffPinConfigError() || getSessionSecretError();
  if (configError) {
    console.error("[POST /api/auth/staff] Configuration block:", configError);
    return Response.json(
      { success: false, error: "Staff authentication is not properly configured on this server." },
      { status: 503 }
    );
  }

  let body: { pin?: string } = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const pin = typeof body.pin === "string" || typeof body.pin === "number" ? String(body.pin) : "";

  if (!verifyStaffPin(pin)) {
    return Response.json(
      { success: false, error: "Invalid staff PIN. Access denied." },
      { status: 401 }
    );
  }

  const response = Response.json({
    success: true,
    message: "Staff authentication successful",
  });

  response.headers.set("Set-Cookie", buildStaffSessionCookieHeader(request));
  return response;
}

export async function DELETE(request?: NextRequest) {
  const response = Response.json({
    success: true,
    message: "Logged out from staff session",
  });

  response.headers.set("Set-Cookie", buildClearStaffSessionCookieHeader(request));
  return response;
}
