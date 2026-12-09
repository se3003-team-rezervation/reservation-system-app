"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import { GraduationCap, KeyRound, Loader2, ArrowLeft, ShieldAlert } from "lucide-react";
import { clearStudentLocalData, parseApiResponse } from "@/lib/clientUtils";

function sanitizeNext(next: string | null): string {
  if (!next) return "/";
  const trimmed = next.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  return trimmed;
}

interface LoginResponse {
  success?: boolean;
  student?: { studentId: string; studentName: string };
}

function StudentLoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = sanitizeNext(params.get("next"));

  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/student", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data.authenticated) {
          router.replace(nextPath);
        } else {
          setChecking(false);
        }
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [nextPath, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!studentId.trim() || !password) {
      setError("Please enter your student ID and password.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/student", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: studentId.trim(),
          password,
        }),
      });
      const parsed = await parseApiResponse<LoginResponse>(
        res,
        "Invalid student credentials."
      );
      if (parsed.ok && parsed.data?.success) {
        clearStudentLocalData(parsed.data.student?.studentId);
        window.dispatchEvent(new Event("dormDineStudentAuthChange"));
        router.replace(nextPath);
      } else {
        setError(parsed.error || "Invalid student credentials.");
      }
    } catch {
      setError("Unable to connect to the server. Please check your internet connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const inputStyle = {
    width: "100%",
    padding: "0.8rem 1rem",
    borderRadius: "0.875rem",
    background: "rgba(255,255,255,0.08)",
    border: "1px solid rgba(255,255,255,0.2)",
    color: "white",
    fontSize: "0.9375rem",
    outline: "none",
    boxSizing: "border-box" as const,
    fontFamily: "inherit",
    minHeight: 44,
  };

  if (checking) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <Navbar />
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={32} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />
      <main className="flex-1 flex items-center justify-center px-3.5 sm:px-5 py-7 sm:py-10">
        <div
          className="glass animate-fade-up w-full max-w-[440px] p-5 sm:p-8 rounded-3xl flex flex-col gap-5"
          style={{ boxShadow: "0 20px 40px rgba(0,0,0,0.4)" }}
        >
          <div className="text-center flex flex-col items-center gap-3">
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: "1.25rem",
                background: "linear-gradient(135deg, rgba(99,102,241,0.32), rgba(79,70,229,0.55))",
                border: "1px solid rgba(129,140,248,0.5)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 8px 24px rgba(99,102,241,0.3)",
              }}
            >
              <GraduationCap size={28} color="#e0e7ff" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-extrabold text-2xl text-white m-0 tracking-tight">
                Student Sign In
              </h1>
              <p className="text-sm mt-2 mb-0 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                Sign in with your pre-registered dormitory student account to book meals and view your QR code.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label
                htmlFor="login-student-id"
                className="text-xs font-medium block mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                Student ID
              </label>
              <input
                id="login-student-id"
                type="text"
                autoComplete="username"
                placeholder="e.g. S20260001"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                autoFocus
                style={{ ...inputStyle, fontFamily: "monospace", letterSpacing: "0.04em" }}
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="text-xs font-medium block mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={inputStyle}
              />
            </div>

            {error && (
              <div role="alert" className="alert-error flex items-center gap-2">
                <ShieldAlert size={17} className="shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              id="student-login-submit-btn"
              className="btn-primary touch-target w-full justify-center"
              disabled={submitting || !studentId.trim() || !password}
            >
              {submitting ? (
                <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <>
                  <KeyRound size={16} aria-hidden="true" />
                  <span>Sign In</span>
                </>
              )}
            </button>
          </form>

          <div
            className="pt-3.5 border-t border-white/10 flex flex-col gap-2.5 text-center"
          >
            <p className="text-xs m-0 leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Self-registration is disabled. Contact dormitory administration if your student account is not listed.
            </p>
            <Link
              href="/"
              className="touch-target inline-flex items-center justify-center gap-1.5 text-sm no-underline font-medium"
              style={{ color: "#e0e7ff" }}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function StudentLoginPage() {
  return (
    <Suspense
      fallback={
        <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={40} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
        </div>
      }
    >
      <StudentLoginContent />
    </Suspense>
  );
}
