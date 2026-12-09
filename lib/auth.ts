import crypto from "node:crypto";
import type { NextRequest } from "next/server";

export const STUDENT_SESSION_COOKIE = "dormdine_student_session";
export const STAFF_SESSION_COOKIE = "dormdine_staff_session";

const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const PASSWORD_SALT = "dormdine-student-auth-v1";

export interface StudentSession {
  role: "student";
  studentId: string;
  studentName: string;
}

export interface AuthSession {
  student: StudentSession | null;
  isStaff: boolean;
}

interface PredefinedStudentRecord {
  studentId: string;
  studentName: string;
  passwordHash: Buffer;
}

/**
 * Sample pre-defined student accounts used for development and testing
 * because no external university identity provider is connected yet.
 * Self-registration is intentionally disabled.
 */
const DEFAULT_SAMPLE_STUDENTS: Array<{
  studentId: string;
  studentName: string;
  password: string;
}> = [
  { studentId: "S20260001", studentName: "Ayse Demir", password: "dorm2026!" },
  { studentId: "S20260002", studentName: "Mehmet Kaya", password: "dorm2026!" },
  { studentId: "S20260003", studentName: "Zeynep Arslan", password: "dorm2026!" },
  { studentId: "S20260004", studentName: "Can Yilmaz", password: "dorm2026!" },
  { studentId: "S12345", studentName: "Demo Student", password: "demo1234" },
];

function hashPassword(password: string): Buffer {
  return crypto.scryptSync(password, PASSWORD_SALT, 32);
}

const DEFAULT_PREDEFINED_MAP: Map<string, PredefinedStudentRecord> = new Map(
  DEFAULT_SAMPLE_STUDENTS.map((acc) => {
    const normalizedId = acc.studentId.trim().toUpperCase();
    return [
      normalizedId,
      {
        studentId: normalizedId,
        studentName: acc.studentName.trim(),
        passwordHash: hashPassword(acc.password),
      },
    ];
  })
);

let cachedEnvConfigRaw: string | undefined;
let cachedEnvMap: Map<string, PredefinedStudentRecord> | null = null;

function getPredefinedStudentMap(): Map<string, PredefinedStudentRecord> {
  const raw = process.env.DORMDINE_STUDENT_ACCOUNTS_JSON;
  if (!raw || !raw.trim()) {
    return DEFAULT_PREDEFINED_MAP;
  }

  if (raw === cachedEnvConfigRaw && cachedEnvMap) {
    return cachedEnvMap;
  }

  const merged = new Map<string, PredefinedStudentRecord>(DEFAULT_PREDEFINED_MAP);
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (
          entry &&
          typeof entry.studentId === "string" &&
          typeof entry.studentName === "string" &&
          typeof entry.password === "string" &&
          entry.studentId.trim() &&
          entry.studentName.trim() &&
          entry.password.length > 0
        ) {
          const normalizedId = entry.studentId.trim().toUpperCase();
          merged.set(normalizedId, {
            studentId: normalizedId,
            studentName: entry.studentName.trim(),
            passwordHash: hashPassword(entry.password),
          });
        }
      }
    }
  } catch (err) {
    console.warn("[auth] Failed to parse DORMDINE_STUDENT_ACCOUNTS_JSON:", err);
  }

  cachedEnvConfigRaw = raw;
  cachedEnvMap = merged;
  return merged;
}

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || "dormdine-dev-session-secret-change-in-prod";
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function authenticateStudent(
  studentId: string,
  password: string
): StudentSession | null {
  const normalizedId = studentId.trim().toUpperCase();
  if (!normalizedId || !password) return null;

  const account = getPredefinedStudentMap().get(normalizedId);
  if (!account) return null;

  const candidateHash = hashPassword(password);
  if (candidateHash.length !== account.passwordHash.length) return null;
  if (!crypto.timingSafeEqual(candidateHash, account.passwordHash)) return null;

  return {
    role: "student",
    studentId: account.studentId,
    studentName: account.studentName,
  };
}

export function createStudentSessionToken(student: StudentSession): string {
  const payload = {
    role: "student" as const,
    studentId: student.studentId,
    studentName: student.studentName,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encoded);
  return `${encoded}.${signature}`;
}

export function verifyStudentSessionToken(token: string | undefined): StudentSession | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = signPayload(encoded);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as {
      role?: string;
      studentId?: string;
      studentName?: string;
      exp?: number;
    };

    if (decoded.role !== "student" || !decoded.studentId || !decoded.exp) {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    // Ensure the student still exists in the pre-defined account registry
    const account = getPredefinedStudentMap().get(decoded.studentId.trim().toUpperCase());
    if (!account) return null;

    return {
      role: "student",
      studentId: account.studentId,
      studentName: account.studentName,
    };
  } catch {
    return null;
  }
}

export function buildStudentSessionCookieHeader(student: StudentSession): string {
  const token = createStudentSessionToken(student);
  return `${STUDENT_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function buildClearStudentSessionCookieHeader(): string {
  return `${STUDENT_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, val);
  }
  return map;
}

function readCookieFromRequest(
  request: Request | NextRequest,
  name: string
): string | undefined {
  const maybeNext = request as NextRequest;
  if (maybeNext.cookies && typeof maybeNext.cookies.get === "function") {
    const found = maybeNext.cookies.get(name)?.value;
    if (found !== undefined) return found;
  }
  const rawHeader = request.headers?.get?.("cookie") ?? null;
  return parseCookieHeader(rawHeader).get(name);
}

export function getAuthSession(request?: Request | NextRequest): AuthSession {
  if (!request) {
    return { student: null, isStaff: false };
  }

  const studentToken = readCookieFromRequest(request, STUDENT_SESSION_COOKIE);
  const staffCookie = readCookieFromRequest(request, STAFF_SESSION_COOKIE);

  return {
    student: verifyStudentSessionToken(studentToken),
    isStaff: staffCookie === "authenticated",
  };
}

export function sanitizeRedirectPath(nextPath: string | null | undefined): string {
  if (!nextPath) return "/";
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  return trimmed;
}
