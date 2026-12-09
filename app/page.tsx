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
      fetch("/api/auth/student", { cache: "no-store" })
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
      setError("Please select a meal before continuing.");
      return;
    }

    setError("");
    router.push(`/reserve?meal=${selectedMeal}`);
  }

  const lockedInputStyle = {
    width: "100%",
    padding: "0.75rem 1rem",
    borderRadius: "0.875rem",
    background: "rgba(255,255,255,0.06)",
    border: "1px solid rgba(255,255,255,0.16)",
    color: "#f8fafc",
    fontSize: "0.9375rem",
    outline: "none",
    boxSizing: "border-box" as const,
    fontFamily: "inherit",
    cursor: "not-allowed",
  };

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />

      <main className="flex-1 flex flex-col items-center px-3.5 sm:px-5 pt-6 sm:pt-8 pb-16 max-w-[680px] mx-auto w-full">
        {/* Hero */}
        <div className="text-center mb-7 sm:mb-9 animate-fade-up w-full">
          <div
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold mb-4"
            style={{
              background: "rgba(99,102,241,0.24)",
              border: "1px solid rgba(129,140,248,0.45)",
              color: "#e0e7ff",
            }}
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>Skip the queue · Reserve your seat</span>
          </div>
          <h1
            style={{
              fontWeight: 800,
              fontSize: "clamp(1.75rem, 6vw, 2.75rem)",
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
                background: "linear-gradient(90deg, #a5b4fc, #818cf8, #c4b5fd)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              Time Slot
            </span>
          </h1>
          <p
            style={{
              color: "var(--text-secondary)",
              fontSize: "0.95rem",
              marginTop: "0.75rem",
              marginBottom: 0,
            }}
          >
            Reserve a slot, choose your meal option, get your QR code, and walk in hassle-free.
          </p>
        </div>

        {/* Form card */}
        <div className="glass animate-fade-up w-full p-4 sm:p-7 flex flex-col gap-6">
          {/* Student account identity */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-bold text-base text-white m-0">
                Student Account
              </h2>
              {student && (
                <span className="badge badge-active">
                  <UserCheck size={13} aria-hidden="true" />
                  Signed In · Identity Locked
                </span>
              )}
            </div>

            {student ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="student-name"
                    className="text-xs flex items-center gap-1.5 mb-1.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <Lock size={12} aria-hidden="true" />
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
                    className="text-xs flex items-center gap-1.5 mb-1.5"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <Lock size={12} aria-hidden="true" />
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
                className="p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{
                  background: "rgba(99,102,241,0.14)",
                  border: "1px solid rgba(129,140,248,0.38)",
                }}
              >
                <div className="flex items-start gap-3">
                  <Lock size={18} color="#c7d2fe" className="shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="m-0 text-white font-semibold text-sm">
                      Student sign-in required
                    </p>
                    <p className="mt-1 mb-0 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                      {authChecked
                        ? "Sign in with your pre-registered student account to book a meal slot."
                        : "Checking student session…"}
                    </p>
                  </div>
                </div>
                <Link
                  href={selectedMeal ? `/login?next=${encodeURIComponent(`/reserve?meal=${selectedMeal}`)}` : "/login"}
                  id="home-signin-btn"
                  className="btn-secondary touch-target justify-center no-underline px-4 py-2 text-sm shrink-0"
                >
                  <LogIn size={15} aria-hidden="true" />
                  Sign In
                </Link>
              </div>
            )}
          </div>

          {/* Meal selection: single column on phones, 3 columns on >= sm */}
          <div>
            <h2 className="font-bold text-base text-white mt-0 mb-3">
              Select Meal
            </h2>
            <div
              data-testid="meal-cards-grid"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              {MEALS.map((m) => (
                <MealCard
                  key={m}
                  meal={m}
                  selected={selectedMeal === m}
                  onClick={() => {
                    setSelectedMeal(m);
                    setError("");
                  }}
                />
              ))}
            </div>
          </div>

          {error && (
            <div role="alert" className="alert-error">
              {error}
            </div>
          )}

          <button
            type="button"
            className="btn-primary touch-target w-full sm:w-auto sm:self-end justify-center"
            onClick={handleContinue}
            id="continue-to-slots"
          >
            Choose Time Slot
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </main>
    </div>
  );
}
