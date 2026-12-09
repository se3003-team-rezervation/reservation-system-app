"use client";
import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import SlotCard from "@/components/SlotCard";
import QRDisplay from "@/components/QRDisplay";
import { TimeSlot, Reservation } from "@/lib/types";
import { ArrowLeft, Loader2, Lock } from "lucide-react";

const MEAL_LABEL: Record<string, string> = {
  breakfast: "☕ Breakfast",
  lunch: "🍽️ Lunch",
  dinner: "🌙 Dinner",
};

interface StudentIdentity {
  studentId: string;
  studentName: string;
}

function ReserveContent() {
  const params = useSearchParams();
  const router = useRouter();
  const meal = params.get("meal") || "";

  const [student, setStudent] = useState<StudentIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const nextUrl = meal ? `/reserve?meal=${encodeURIComponent(meal)}` : "/";

    fetch("/api/auth/student")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (!data.authenticated || !data.student) {
          router.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
          return;
        }
        setStudent(data.student);
        setCheckingAuth(false);
        if (!meal) {
          router.replace("/");
        }
      })
      .catch(() => {
        if (active) {
          router.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
        }
      });

    return () => {
      active = false;
    };
  }, [meal, router]);

  useEffect(() => {
    if (checkingAuth || !student || !meal) return;
    let active = true;
    fetch(`/api/slots?meal=${encodeURIComponent(meal)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setSlots(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [checkingAuth, student, meal]);

  async function handleReserve() {
    if (!selectedSlot) {
      setError("Please select a time slot.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: selectedSlot }),
      });

      if (res.status === 401) {
        const nextUrl = meal ? `/reserve?meal=${encodeURIComponent(meal)}` : "/";
        router.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create reservation.");
      } else {
        setReservation(data);
        // Cache under student-scoped key for offline QR fallback
        if (student) {
          try {
            const storageKey = `dormDineReservations_${student.studentId}`;
            const existing: Reservation[] = JSON.parse(
              localStorage.getItem(storageKey) || "[]"
            );
            const filtered = existing.filter((r) => r.id !== data.id);
            filtered.unshift(data);
            localStorage.setItem(storageKey, JSON.stringify(filtered));
          } catch {
            // ignore storage errors
          }
        }
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingAuth || !student) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <Navbar />
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={32} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
        </div>
      </div>
    );
  }

  if (reservation) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <Navbar />
        <main
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "2.5rem 1.25rem 4rem",
          }}
        >
          <QRDisplay reservation={reservation} />
          <button
            className="btn-secondary"
            onClick={() => router.push("/my-reservations")}
            id="go-to-my-reservations"
            style={{ marginTop: "1.5rem" }}
          >
            View My Reservations
          </button>
        </main>
      </div>
    );
  }

  const lockedFieldStyle = {
    width: "100%",
    padding: "0.625rem 0.875rem",
    borderRadius: "0.75rem",
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.1)",
    color: "rgba(255,255,255,0.85)",
    fontSize: "0.875rem",
    outline: "none",
    boxSizing: "border-box" as const,
    cursor: "not-allowed",
  };

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />
      <main
        style={{
          flex: 1,
          maxWidth: 640,
          margin: "0 auto",
          width: "100%",
          padding: "2rem 1.25rem 4rem",
          display: "flex",
          flexDirection: "column",
          gap: "1.5rem",
        }}
      >
        {/* Back + title */}
        <div>
          <button
            onClick={() => router.push("/")}
            className="btn-secondary"
            id="back-btn"
            style={{ padding: "0.5rem 1rem", fontSize: "0.875rem", marginBottom: "1.25rem" }}
          >
            <ArrowLeft size={14} />
            Back
          </button>
          <h1
            style={{
              fontWeight: 800,
              fontSize: "1.625rem",
              color: "white",
              margin: 0,
              letterSpacing: "-0.02em",
            }}
          >
            Select a Time Slot
          </h1>
          <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "0.9rem", marginTop: "0.375rem" }}>
            {MEAL_LABEL[meal]}
          </p>
        </div>

        {/* Locked student identity from session */}
        <div
          className="glass"
          style={{
            padding: "1rem 1.25rem",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "0.75rem",
          }}
        >
          <div>
            <label
              htmlFor="reserve-student-name"
              style={{
                fontSize: "0.75rem",
                color: "rgba(255,255,255,0.5)",
                display: "flex",
                alignItems: "center",
                gap: "0.3rem",
                marginBottom: "0.3rem",
              }}
            >
              <Lock size={11} />
              Student Name
            </label>
            <input
              id="reserve-student-name"
              data-testid="reserve-student-name"
              type="text"
              value={student.studentName}
              readOnly
              aria-readonly="true"
              style={lockedFieldStyle}
            />
          </div>
          <div>
            <label
              htmlFor="reserve-student-id"
              style={{
                fontSize: "0.75rem",
                color: "rgba(255,255,255,0.5)",
                display: "flex",
                alignItems: "center",
                gap: "0.3rem",
                marginBottom: "0.3rem",
              }}
            >
              <Lock size={11} />
              Student ID
            </label>
            <input
              id="reserve-student-id"
              data-testid="reserve-student-id"
              type="text"
              value={student.studentId}
              readOnly
              aria-readonly="true"
              style={{ ...lockedFieldStyle, fontFamily: "monospace", letterSpacing: "0.04em" }}
            />
          </div>
        </div>

        {loading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: "3rem" }}>
            <Loader2 size={32} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {slots.map((slot) => (
              <SlotCard
                key={slot.id}
                slot={slot}
                selected={selectedSlot === slot.id}
                onClick={() => setSelectedSlot(slot.id)}
              />
            ))}
          </div>
        )}

        {error && (
          <div
            role="alert"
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

        {!loading && (
          <button
            className="btn-primary"
            onClick={handleReserve}
            disabled={!selectedSlot || submitting}
            id="confirm-reservation"
            style={{ alignSelf: "flex-end" }}
          >
            {submitting ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : null}
            {submitting ? "Reserving…" : "Confirm Reservation"}
          </button>
        )}
      </main>
    </div>
  );
}

export default function ReservePage() {
  return (
    <Suspense
      fallback={
        <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={40} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
        </div>
      }
    >
      <ReserveContent />
    </Suspense>
  );
}
