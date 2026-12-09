"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import { GraduationCap, KeyRound, Loader2, ArrowLeft, ShieldAlert } from "lucide-react";

function sanitizeNext(next: string | null): string {
  if (!next) return "/";
  const trimmed = next.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  return trimmed;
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
    fetch("/api/auth/student")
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
      const data = await res.json();
      if (res.ok && data.success) {
        window.dispatchEvent(new Event("dormDineStudentAuthChange"));
        router.replace(nextPath);
      } else {
        setError(data.error || "Invalid student credentials.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const inputStyle = {
    width: "100%",
    padding: "0.8rem 1rem",
    borderRadius: "0.875rem",
    background: "rgba(255,255,255,0.07)",
    border: "1px solid rgba(255,255,255,0.14)",
    color: "white",
    fontSize: "0.9375rem",
    outline: "none",
    boxSizing: "border-box" as const,
    fontFamily: "inherit",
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
      <main
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem 1.25rem 4rem",
        }}
      >
        <div
          className="glass animate-fade-up"
          style={{
            maxWidth: 440,
            width: "100%",
            padding: "2.25rem 2rem",
            borderRadius: "1.5rem",
            display: "flex",
            flexDirection: "column",
            gap: "1.25rem",
            boxShadow: "0 20px 40px rgba(0,0,0,0.4)",
          }}
        >
          <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem" }}>
            <div
              style={{
                width: 60,
                height: 60,
                borderRadius: "1.25rem",
                background: "linear-gradient(135deg, rgba(99,102,241,0.28), rgba(79,70,229,0.5))",
                border: "1px solid rgba(99,102,241,0.45)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 8px 24px rgba(99,102,241,0.3)",
              }}
            >
              <GraduationCap size={28} color="#a5b4fc" />
            </div>
            <div>
              <h1 style={{ fontWeight: 800, fontSize: "1.5rem", color: "white", margin: 0, letterSpacing: "-0.02em" }}>
                Student Sign In
              </h1>
              <p style={{ color: "rgba(255,255,255,0.55)", fontSize: "0.875rem", marginTop: "0.45rem", lineHeight: 1.5 }}>
                Sign in with your pre-registered dormitory student account to book meals and view your QR code.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div>
              <label
                htmlFor="login-student-id"
                style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.6)", display: "block", marginBottom: "0.35rem" }}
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
                style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.6)", display: "block", marginBottom: "0.35rem" }}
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
              <div
                role="alert"
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "0.75rem",
                  background: "rgba(244,63,94,0.15)",
                  border: "1px solid rgba(244,63,94,0.35)",
                  color: "#fda4af",
                  fontSize: "0.85rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                }}
              >
                <ShieldAlert size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              id="student-login-submit-btn"
              className="btn-primary"
              disabled={submitting || !studentId.trim() || !password}
              style={{ width: "100%", justifyContent: "center", padding: "0.875rem" }}
            >
              {submitting ? (
                <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <>
                  <KeyRound size={16} />
                  <span>Sign In</span>
                </>
              )}
            </button>
          </form>

          <div
            style={{
              paddingTop: "0.875rem",
              borderTop: "1px solid rgba(255,255,255,0.08)",
              display: "flex",
              flexDirection: "column",
              gap: "0.625rem",
              textAlign: "center",
            }}
          >
            <p style={{ color: "rgba(255,255,255,0.4)", fontSize: "0.75rem", margin: 0, lineHeight: 1.5 }}>
              Self-registration is disabled. Contact dormitory administration if your student account is not listed.
            </p>
            <Link
              href="/"
              style={{
                color: "rgba(255,255,255,0.65)",
                fontSize: "0.8125rem",
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.35rem",
              }}
            >
              <ArrowLeft size={14} />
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
