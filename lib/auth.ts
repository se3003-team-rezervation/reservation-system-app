import crypto from "node:crypto";
import type { NextRequest } from "next/server";

export const STUDENT_SESSION_COOKIE = "dormdine_student_session";
export const STAFF_SESSION_COOKIE = "dormdine_staff_session";

const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const PASSWORD_SALT = "dormdine-student-auth-v1";
const DEV_SESSION_SECRET = "dormdine-dev-session-secret-change-in-prod";
const DEV_DEFAULT_STAFF_PIN = "1234";

export interface StudentSession {
  role: "student";
  studentId: string;
  studentName: string;
}

export interface StaffSession {
  role: "staff";
  iat: number;
  exp: number;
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

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Validates that production deployments explicitly set a strong SESSION_SECRET
 * rather than falling back to the development default.
 */
export function getSessionSecretError(): string | null {
  const configured = process.env.SESSION_SECRET?.trim() || "";
  if (isProductionRuntime()) {
    if (!configured || configured === DEV_SESSION_SECRET || configured.length < 16) {
      return "Server configuration error: SESSION_SECRET must be set to a strong non-default value (min 16 characters) in production.";
    }
  }
  return null;
}

/**
 * Validates that production deployments explicitly set a non-default STAFF_PIN.
 */
export function getStaffPinConfigError(): string | null {
  const configured = process.env.STAFF_PIN?.trim() || "";
  if (isProductionRuntime()) {
    if (!configured || configured === DEV_DEFAULT_STAFF_PIN) {
      return "Server configuration error: STAFF_PIN must be set to a non-default value in production.";
    }
  }
  return null;
}

export function getExpectedStaffPin(): string | null {
  if (getStaffPinConfigError()) return null;
  return process.env.STAFF_PIN?.trim() || DEV_DEFAULT_STAFF_PIN;
}

function getSessionSecret(): string | null {
  if (getSessionSecretError()) return null;
  return process.env.SESSION_SECRET?.trim() || DEV_SESSION_SECRET;
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

function verifySignedToken(token: string | undefined): Record<string, unknown> | null {
  if (!token) return null;
  const secret = getSessionSecret();
  if (!secret) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = signPayload(encoded, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Record<string, unknown>;
    if (typeof decoded.exp !== "number" || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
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

export function verifyStaffPin(pin: string): boolean {
  const expected = getExpectedStaffPin();
  if (!expected || !pin) return false;
  const providedBuf = Buffer.from(pin.trim(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function createStudentSessionToken(student: StudentSession): string {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error(getSessionSecretError() || "Missing SESSION_SECRET");
  }
  const payload = {
    role: "student" as const,
    studentId: student.studentId,
    studentName: student.studentName,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encoded, secret);
  return `${encoded}.${signature}`;
}

export function createStaffSessionToken(): string {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error(getSessionSecretError() || "Missing SESSION_SECRET");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: StaffSession = {
    role: "staff",
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encoded, secret);
  return `${encoded}.${signature}`;
}

export function verifyStudentSessionToken(token: string | undefined): StudentSession | null {
  const decoded = verifySignedToken(token);
  if (!decoded || decoded.role !== "student" || typeof decoded.studentId !== "string") {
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
}

export function verifyStaffSessionToken(token: string | undefined): StaffSession | null {
  const decoded = verifySignedToken(token);
  if (!decoded || decoded.role !== "staff") {
    return null;
  }
  return {
    role: "staff",
    iat: typeof decoded.iat === "number" ? decoded.iat : 0,
    exp: decoded.exp as number,
  };
}

function shouldUseSecureCookie(request?: Request | NextRequest): boolean {
  if (!request) return false;
  const proto = request.headers?.get?.("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim().toLowerCase() === "https";
  return typeof request.url === "string" && request.url.startsWith("https://");
}

export function buildStudentSessionCookieHeader(
  student: StudentSession,
  request?: Request | NextRequest
): string {
  const token = createStudentSessionToken(student);
  const secureAttr = shouldUseSecureCookie(request) ? "; Secure" : "";
  return `${STUDENT_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secureAttr}`;
}

export function buildClearStudentSessionCookieHeader(
  request?: Request | NextRequest
): string {
  const secureAttr = shouldUseSecureCookie(request) ? "; Secure" : "";
  return `${STUDENT_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`;
}

export function buildStaffSessionCookieHeader(
  request?: Request | NextRequest
): string {
  const token = createStaffSessionToken();
  const secureAttr = shouldUseSecureCookie(request) ? "; Secure" : "";
  return `${STAFF_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secureAttr}`;
}

export function buildClearStaffSessionCookieHeader(
  request?: Request | NextRequest
): string {
  const secureAttr = shouldUseSecureCookie(request) ? "; Secure" : "";
  return `${STAFF_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`;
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
  const staffToken = readCookieFromRequest(request, STAFF_SESSION_COOKIE);

  return {
    student: verifyStudentSessionToken(studentToken),
    isStaff: Boolean(verifyStaffSessionToken(staffToken)),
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
