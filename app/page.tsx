"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import MealCard from "@/components/MealCard";
import { Meal } from "@/lib/types";
import { ArrowRight, Sparkles, Lock, LogIn, UserCheck } from "lucide-react";

const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];

interface StudentIdentity {
  studentId: string;
  studentName: string;
}

export default function HomePage() {
  const router = useRouter();
  const [selectedMeal, setSelectedMeal] = useState<Meal | null>(null);
  const [student, setStudent] = useState<StudentIdentity | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadSession = () => {
      fetch("/api/auth/student")
        .then((r) => r.json())
        .then((data) => {
          if (!active) return;
          setStudent(data.authenticated ? data.student : null);
          setAuthChecked(true);
        })
        .catch(() => {
          if (!active) return;
          setStudent(null);
          setAuthChecked(true);
        });
    };

    loadSession();
    window.addEventListener("dormDineStudentAuthChange", loadSession);
    return () => {
      active = false;
      window.removeEventListener("dormDineStudentAuthChange", loadSession);
    };
  }, []);

  function handleContinue() {
    if (!student) {
      const target = selectedMeal ? `/reserve?meal=${selectedMeal}` : "/";
      router.push(`/login?next=${encodeURIComponent(target)}`);
      return;
    }

    if (!selectedMeal) {
      setError("Please select a meal.");
      return;
    }

    setError("");
    router.push(`/reserve?meal=${selectedMeal}`);
  }

  const lockedInputStyle = {
    width: "100%",
    padding: "0.75rem 1rem",
    borderRadius: "0.875rem",
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.1)",
    color: "rgba(255,255,255,0.85)",
    fontSize: "0.9375rem",
    outline: "none",
    boxSizing: "border-box" as const,
    fontFamily: "inherit",
    cursor: "not-allowed",
  };

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />

      <main
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "2rem 1.25rem 4rem",
          maxWidth: 680,
          margin: "0 auto",
          width: "100%",
        }}
      >
        {/* Hero */}
        <div style={{ textAlign: "center", marginBottom: "2.5rem" }} className="animate-fade-up">
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.375rem 1rem",
              borderRadius: 9999,
              background: "rgba(99,102,241,0.2)",
              border: "1px solid rgba(99,102,241,0.35)",
              color: "#a5b4fc",
              fontSize: "0.8125rem",
              fontWeight: 600,
              marginBottom: "1.25rem",
            }}
          >
            <Sparkles size={13} />
            Skip the queue · Reserve your seat
          </div>
          <h1
            style={{
              fontWeight: 800,
              fontSize: "clamp(1.875rem, 5vw, 2.75rem)",
              lineHeight: 1.15,
              color: "white",
              margin: 0,
              letterSpacing: "-0.03em",
            }}
          >
            Book Your Cafeteria
            <br />
            <span
              style={{
                background: "linear-gradient(90deg, #818cf8, #6366f1, #a78bfa)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              Time Slot
            </span>
          </h1>
          <p
            style={{
              color: "rgba(255,255,255,0.5)",
              fontSize: "1rem",
              marginTop: "0.875rem",
            }}
          >
            Reserve a slot, get your QR code, and walk in hassle-free.
          </p>
        </div>

        {/* Form card */}
        <div
          className="glass animate-fade-up"
          style={{
            width: "100%",
            padding: "2rem 1.75rem",
            display: "flex",
            flexDirection: "column",
            gap: "1.5rem",
          }}
        >
          {/* Student account identity */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
              <h2 style={{ fontWeight: 700, fontSize: "1rem", color: "rgba(255,255,255,0.85)", margin: 0 }}>
                Student Account
              </h2>
              {student && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.25rem 0.65rem",
                    borderRadius: "9999px",
                    background: "rgba(16,185,129,0.15)",
                    border: "1px solid rgba(16,185,129,0.3)",
                    color: "#6ee7b7",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                  }}
                >
                  <UserCheck size={13} />
                  Signed In · Identity Locked
                </span>
              )}
            </div>

            {student ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem" }}>
                <div>
                  <label
                    htmlFor="student-name"
                    style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.55)", display: "flex", alignItems: "center", gap: "0.3rem", marginBottom: "0.375rem" }}
                  >
                    <Lock size={12} />
                    Full Name
                  </label>
                  <input
                    id="student-name"
                    data-testid="locked-student-name"
                    type="text"
                    value={student.studentName}
                    readOnly
                    aria-readonly="true"
                    style={lockedInputStyle}
                  />
                </div>
                <div>
                  <label
                    htmlFor="student-id"
                    style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.55)", display: "flex", alignItems: "center", gap: "0.3rem", marginBottom: "0.375rem" }}
                  >
                    <Lock size={12} />
                    Student ID
                  </label>
                  <input
                    id="student-id"
                    data-testid="locked-student-id"
                    type="text"
                    value={student.studentId}
                    readOnly
                    aria-readonly="true"
                    style={{ ...lockedInputStyle, fontFamily: "monospace", letterSpacing: "0.04em" }}
                  />
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: "1rem 1.125rem",
                  borderRadius: "0.875rem",
                  background: "rgba(99,102,241,0.1)",
                  border: "1px solid rgba(99,102,241,0.3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "0.875rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <Lock size={18} color="#a5b4fc" style={{ flexShrink: 0 }} />
                  <div>
                    <p style={{ margin: 0, color: "white", fontWeight: 600, fontSize: "0.9rem" }}>
                      Student sign-in required
                    </p>
                    <p style={{ margin: "0.2rem 0 0", color: "rgba(255,255,255,0.55)", fontSize: "0.8rem" }}>
                      {authChecked
                        ? "Sign in with your pre-registered student account to book a meal slot."
                        : "Checking student session…"}
                    </p>
                  </div>
                </div>
                <Link
                  href={selectedMeal ? `/login?next=${encodeURIComponent(`/reserve?meal=${selectedMeal}`)}` : "/login"}
                  id="home-signin-btn"
                  className="btn-secondary"
                  style={{ textDecoration: "none", padding: "0.5rem 0.9rem", fontSize: "0.8125rem" }}
                >
                  <LogIn size={14} />
                  Sign In
                </Link>
              </div>
            )}
          </div>

          {/* Meal selection */}
          <div>
            <h2 style={{ fontWeight: 700, fontSize: "1rem", color: "rgba(255,255,255,0.85)", margin: "0 0 0.875rem" }}>
              Select Meal
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "0.75rem",
              }}
            >
              {MEALS.map((m) => (
                <MealCard
                  key={m}
                  meal={m}
                  selected={selectedMeal === m}
                  onClick={() => setSelectedMeal(m)}
                />
              ))}
            </div>
          </div>

          {error && (
            <div
              style={{
                padding: "0.75rem 1rem",
                borderRadius: "0.75rem",
                background: "rgba(244,63,94,0.15)",
                border: "1px solid rgba(244,63,94,0.3)",
                color: "#fda4af",
                fontSize: "0.875rem",
              }}
            >
              {error}
            </div>
          )}

          <button
            className="btn-primary"
            onClick={handleContinue}
            id="continue-to-slots"
            style={{ alignSelf: "flex-end" }}
          >
            Choose Time Slot
            <ArrowRight size={16} />
          </button>
        </div>
      </main>
    </div>
  );
}
