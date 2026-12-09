"use client";
import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import SlotCard from "@/components/SlotCard";
import QRDisplay from "@/components/QRDisplay";
import { TimeSlot, Reservation, MenuItem } from "@/lib/types";
import { ArrowLeft, Loader2, Lock, UtensilsCrossed, Calendar, Clock, CheckCircle2 } from "lucide-react";

const MEAL_LABEL: Record<string, string> = {
  breakfast: "☕ Breakfast",
  lunch: "🍽️ Lunch",
  dinner: "🌙 Dinner",
};

interface StudentIdentity {
  studentId: string;
  studentName: string;
}

function getTodayDate(): string {
  return new Date().toISOString().split("T")[0];
}

function ReserveContent() {
  const params = useSearchParams();
  const router = useRouter();
  const meal = params.get("meal") || "";
  const [reservationDate] = useState<string>(getTodayDate);

  const [student, setStudent] = useState<StudentIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [selectedMenuItem, setSelectedMenuItem] = useState<string | null>(null);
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
    Promise.all([
      fetch(`/api/slots?meal=${encodeURIComponent(meal)}`).then((r) => r.json()),
      fetch(
        `/api/menu?meal=${encodeURIComponent(meal)}&date=${encodeURIComponent(reservationDate)}`
      ).then((r) => r.json()),
    ])
      .then(([slotsData, menuData]) => {
        if (!active) return;
        setSlots(Array.isArray(slotsData) ? slotsData : []);
        setMenuItems(Array.isArray(menuData) ? menuData : []);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [checkingAuth, student, meal, reservationDate]);

  async function handleReserve() {
    if (!selectedSlot) {
      setError("Please select a time slot.");
      return;
    }
    if (!selectedMenuItem) {
      setError("Please select a dish for your meal.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slotId: selectedSlot,
          menuItemId: selectedMenuItem,
          date: reservationDate,
        }),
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

  const chosenSlotObj = slots.find((s) => s.id === selectedSlot) ?? null;
  const chosenDishObj = menuItems.find((m) => m.id === selectedMenuItem) ?? null;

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
          maxWidth: 680,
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
            Select Time Slot &amp; Dish
          </h1>
          <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "0.9rem", marginTop: "0.375rem" }}>
            {MEAL_LABEL[meal]} &nbsp;·&nbsp; {reservationDate}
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
          <>
            {/* Step 1: Time Slot Selection */}
            <section style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <h2 style={{ fontWeight: 700, fontSize: "1rem", color: "rgba(255,255,255,0.9)", margin: 0 }}>
                1. Choose Time Slot
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {slots.map((slot) => (
                  <SlotCard
                    key={slot.id}
                    slot={slot}
                    selected={selectedSlot === slot.id}
                    onClick={() => {
                      setSelectedSlot(slot.id);
                      setError("");
                    }}
                  />
                ))}
              </div>
            </section>

            {/* Step 2: Dish Selection (shown after choosing a time slot) */}
            {selectedSlot && (
              <section
                data-testid="dish-selection-section"
                className="animate-fade-up"
                style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                  <h2 style={{ fontWeight: 700, fontSize: "1rem", color: "rgba(255,255,255,0.9)", margin: 0 }}>
                    2. Choose Your Dish ({reservationDate})
                  </h2>
                  <span style={{ fontSize: "0.8rem", color: "rgba(255,255,255,0.45)" }}>
                    {MEAL_LABEL[meal]} Menu
                  </span>
                </div>

                {menuItems.length === 0 ? (
                  <div
                    className="glass"
                    style={{
                      padding: "1.5rem",
                      textAlign: "center",
                      color: "rgba(255,255,255,0.5)",
                      fontSize: "0.9rem",
                    }}
                  >
                    No dishes are currently available for {MEAL_LABEL[meal]} on {reservationDate}.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
                    {menuItems.map((item) => {
                      const isSoldOut = item.reserved >= item.quota || !item.available;
                      const remaining = Math.max(item.quota - item.reserved, 0);
                      const isSelected = selectedMenuItem === item.id;
                      const pct = Math.min(100, Math.round((item.reserved / item.quota) * 100));
                      const fillColor = pct >= 90 ? "#f43f5e" : pct >= 60 ? "#f59e0b" : "#10b981";

                      return (
                        <button
                          key={item.id}
                          type="button"
                          id={`dish-${item.id}`}
                          data-testid={`dish-card-${item.id}`}
                          disabled={isSoldOut}
                          aria-pressed={isSelected}
                          onClick={isSoldOut ? undefined : () => {
                            setSelectedMenuItem(item.id);
                            setError("");
                          }}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.65rem",
                            padding: "1.125rem 1.25rem",
                            borderRadius: "1rem",
                            cursor: isSoldOut ? "not-allowed" : "pointer",
                            border: isSelected
                              ? "2px solid rgba(99,102,241,0.75)"
                              : isSoldOut
                              ? "2px solid rgba(244,63,94,0.25)"
                              : "2px solid rgba(255,255,255,0.1)",
                            background: isSelected
                              ? "rgba(99,102,241,0.18)"
                              : isSoldOut
                              ? "rgba(244,63,94,0.06)"
                              : "rgba(255,255,255,0.06)",
                            opacity: isSoldOut ? 0.55 : 1,
                            transition: "all 0.2s ease",
                            width: "100%",
                            textAlign: "left",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                              <UtensilsCrossed size={15} color={isSoldOut ? "#fda4af" : "#a5b4fc"} />
                              <span style={{ fontWeight: 700, fontSize: "0.95rem", color: "white" }}>
                                {item.name}
                              </span>
                            </div>
                            {isSoldOut ? (
                              <span className="badge badge-full">Sold Out</span>
                            ) : isSelected ? (
                              <span className="badge badge-active">Selected</span>
                            ) : null}
                          </div>

                          <div className="progress-bar">
                            <div
                              className="progress-fill"
                              style={{ width: `${pct}%`, background: fillColor }}
                            />
                          </div>

                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.8rem" }}>
                            <span style={{ color: "rgba(255,255,255,0.5)" }}>
                              {item.reserved} / {item.quota} reserved
                            </span>
                            <span style={{ fontWeight: 600, color: isSoldOut ? "#fda4af" : "#6ee7b7" }}>
                              {isSoldOut ? "0 portions left" : `${remaining} portions available`}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Step 3: Confirmation Summary showing Date, Time Slot, and Selected Dish */}
            {chosenSlotObj && chosenDishObj && (
              <section
                data-testid="reservation-summary"
                className="glass animate-fade-up"
                style={{
                  padding: "1.25rem",
                  border: "1px solid rgba(99,102,241,0.35)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <CheckCircle2 size={17} color="#6ee7b7" />
                  <h2 style={{ fontWeight: 700, fontSize: "0.95rem", color: "white", margin: 0 }}>
                    3. Reservation Summary
                  </h2>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.625rem" }}>
                  <div style={{ padding: "0.65rem 0.85rem", borderRadius: "0.75rem", background: "rgba(255,255,255,0.05)" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.72rem", color: "rgba(255,255,255,0.5)" }}>
                      <Calendar size={12} /> Date
                    </span>
                    <p data-testid="summary-date" style={{ margin: "0.25rem 0 0", color: "white", fontWeight: 700, fontSize: "0.875rem" }}>
                      {reservationDate}
                    </p>
                  </div>
                  <div style={{ padding: "0.65rem 0.85rem", borderRadius: "0.75rem", background: "rgba(255,255,255,0.05)" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.72rem", color: "rgba(255,255,255,0.5)" }}>
                      <Clock size={12} /> Time Slot
                    </span>
                    <p data-testid="summary-time" style={{ margin: "0.25rem 0 0", color: "white", fontWeight: 700, fontSize: "0.875rem" }}>
                      {chosenSlotObj.startTime} – {chosenSlotObj.endTime}
                    </p>
                  </div>
                  <div style={{ padding: "0.65rem 0.85rem", borderRadius: "0.75rem", background: "rgba(255,255,255,0.05)" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.72rem", color: "rgba(255,255,255,0.5)" }}>
                      <UtensilsCrossed size={12} /> Selected Dish
                    </span>
                    <p data-testid="summary-dish" style={{ margin: "0.25rem 0 0", color: "#a5b4fc", fontWeight: 700, fontSize: "0.875rem" }}>
                      {chosenDishObj.name}
                    </p>
                  </div>
                </div>
              </section>
            )}
          </>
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
            disabled={!selectedSlot || !selectedMenuItem || submitting}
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
