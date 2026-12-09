import type { NextRequest } from "next/server";
import {
  authenticateStudent,
  buildClearStudentSessionCookieHeader,
  buildStudentSessionCookieHeader,
  getAuthSession,
  getSessionSecretError,
} from "../../../../lib/auth.ts";

export async function GET(request: NextRequest) {
  const { student } = getAuthSession(request);
  return Response.json({
    authenticated: Boolean(student),
    student,
  });
}

export async function POST(request: NextRequest) {
  const secretError = getSessionSecretError();
  if (secretError) {
    console.error("[POST /api/auth/student] Configuration block:", secretError);
    return Response.json(
      {
        success: false,
        error: "Student authentication is not properly configured on this server.",
      },
      { status: 503 }
    );
  }

  let body: { studentId?: string; password?: string } = {};
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { success: false, error: "Invalid request payload" },
      { status: 400 }
    );
  }

  const studentId = typeof body.studentId === "string" ? body.studentId : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!studentId.trim() || !password) {
    return Response.json(
      { success: false, error: "Student ID and password are required." },
      { status: 400 }
    );
  }

  const student = authenticateStudent(studentId, password);
  if (!student) {
    return Response.json(
      {
        success: false,
        error: "Invalid student ID or password. Only pre-registered student accounts can sign in.",
      },
      { status: 401 }
    );
  }

  const response = Response.json({
    success: true,
    student,
  });

  response.headers.set("Set-Cookie", buildStudentSessionCookieHeader(student, request));
  return response;
}

export async function DELETE(request?: NextRequest) {
  const response = Response.json({
    success: true,
    message: "Signed out from student session",
  });
  response.headers.set("Set-Cookie", buildClearStudentSessionCookieHeader(request));
  return response;
}
