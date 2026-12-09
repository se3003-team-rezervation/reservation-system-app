"use client";
import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import SlotCard from "@/components/SlotCard";
import QRDisplay from "@/components/QRDisplay";
import { TimeSlot, Reservation, MenuItem } from "@/lib/types";
import { getIstanbulToday, isSlotEnded } from "@/lib/time";
import { parseApiResponse } from "@/lib/clientUtils";
import {
  ArrowLeft,
  Loader2,
  Lock,
  UtensilsCrossed,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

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
  const [clientNow, setClientNow] = useState<Date | null>(null);
  const [reservationDate, setReservationDate] = useState<string>("");

  const [student, setStudent] = useState<StudentIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [selectedMenuItem, setSelectedMenuItem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const nextUrl = meal ? `/reserve?meal=${encodeURIComponent(meal)}` : "/";

    fetch("/api/auth/student", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (!data.authenticated || !data.student) {
          router.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
          return;
        }
        const now = new Date();
        setClientNow(now);
        setReservationDate(getIstanbulToday(now));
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
    if (checkingAuth || !student || !meal || !reservationDate) return;
    let active = true;

    Promise.all([
      fetch(`/api/slots?meal=${encodeURIComponent(meal)}`, { cache: "no-store" }).then((r) =>
        parseApiResponse<TimeSlot[]>(r, "Failed to load time slots")
      ),
      fetch(
        `/api/menu?meal=${encodeURIComponent(meal)}&date=${encodeURIComponent(reservationDate)}`,
        { cache: "no-store" }
      ).then((r) => parseApiResponse<MenuItem[]>(r, "Failed to load menu options")),
    ])
      .then(([slotsRes, menuRes]) => {
        if (!active) return;
        if (!slotsRes.ok || !menuRes.ok) {
          setLoadError(slotsRes.error || menuRes.error || "Unable to load reservation options.");
        } else {
          setLoadError("");
        }
        setSlots(Array.isArray(slotsRes.data) ? slotsRes.data : []);
        setMenuItems(Array.isArray(menuRes.data) ? menuRes.data : []);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError("Unable to reach the server. Check your connection and try reloading.");
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [checkingAuth, student, meal, reservationDate, reloadTick]);

  async function handleReserve() {
    if (!selectedSlot) {
      setError("Please select an available time slot.");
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

      const parsed = await parseApiResponse<Reservation>(
        res,
        "Failed to create reservation."
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.error || "Failed to create reservation.");
      } else {
        setReservation(parsed.data);
        if (student) {
          try {
            const storageKey = `dormDineReservations_${student.studentId}`;
            const existing: Reservation[] = JSON.parse(
              localStorage.getItem(storageKey) || "[]"
            );
            const filtered = existing.filter((r) => r.id !== parsed.data!.id);
            filtered.unshift(parsed.data);
            localStorage.setItem(storageKey, JSON.stringify(filtered));
          } catch {
            // ignore storage errors
          }
        }
      }
    } catch {
      setError("Unable to connect to the server. Please check your connection and try again.");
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
        <main className="flex-1 flex flex-col items-center px-3.5 sm:px-5 py-8 pb-16">
          <QRDisplay reservation={reservation} />
          <button
            type="button"
            className="btn-secondary touch-target mt-6 w-full max-w-[420px] justify-center"
            onClick={() => router.push("/my-reservations")}
            id="go-to-my-reservations"
          >
            View My Reservations
          </button>
        </main>
      </div>
    );
  }

  const chosenSlotObj = slots.find((s) => s.id === selectedSlot) ?? null;
  const chosenDishObj = menuItems.find((m) => m.id === selectedMenuItem) ?? null;
  const allSlotsEnded =
    Boolean(clientNow) &&
    slots.length > 0 &&
    slots.every((s) => isSlotEnded(s.endTime, reservationDate, clientNow ?? undefined));
  const allDishesSoldOut =
    menuItems.length > 0 &&
    menuItems.every((m) => m.reserved >= m.quota || !m.available);

  const lockedFieldStyle = {
    width: "100%",
    padding: "0.625rem 0.875rem",
    borderRadius: "0.75rem",
    background: "rgba(255,255,255,0.06)",
    border: "1px solid rgba(255,255,255,0.16)",
    color: "#f8fafc",
    fontSize: "0.875rem",
    outline: "none",
    boxSizing: "border-box" as const,
    cursor: "not-allowed",
  };

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />
      <main className="flex-1 max-w-[680px] mx-auto w-full px-3.5 sm:px-5 py-6 sm:py-8 pb-16 flex flex-col gap-6">
        {/* Back + title */}
        <div>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="btn-secondary touch-target mb-4 px-4 py-2 text-sm"
            id="back-btn"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back
          </button>
          <h1 className="font-extrabold text-2xl text-white m-0 tracking-tight">
            Select Time Slot &amp; Dish
          </h1>
          <p className="text-sm mt-1.5 mb-0" style={{ color: "var(--text-secondary)" }}>
            {MEAL_LABEL[meal]} &nbsp;·&nbsp; {reservationDate} (Europe/Istanbul)
          </p>
        </div>

        {/* Locked student identity from session */}
        <div className="glass p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="reserve-student-name"
              className="text-xs flex items-center gap-1.5 mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              <Lock size={11} aria-hidden="true" />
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
              className="text-xs flex items-center gap-1.5 mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              <Lock size={11} aria-hidden="true" />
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
          <div className="glass p-8 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 size={32} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
            <p className="m-0 text-sm" style={{ color: "var(--text-secondary)" }}>
              Loading available time slots and menu options for {MEAL_LABEL[meal]}…
            </p>
          </div>
        ) : (
          <>
            {loadError && (
              <div role="alert" className="alert-error flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2">
                  <AlertCircle size={17} className="shrink-0" aria-hidden="true" />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  className="btn-secondary touch-target px-3 py-1.5 text-xs"
                  onClick={() => {
                    setLoading(true);
                    setReloadTick((t) => t + 1);
                  }}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}

            {/* Step 1: Time Slot Selection */}
            <section className="flex flex-col gap-3">
              <h2 className="font-bold text-base text-white m-0">
                1. Choose Time Slot
              </h2>

              {slots.length === 0 ? (
                <div className="glass p-5 text-center flex flex-col items-center gap-3">
                  <p className="m-0 text-sm text-white font-semibold">
                    No active time slots for {MEAL_LABEL[meal]} right now.
                  </p>
                  <p className="m-0 text-xs" style={{ color: "var(--text-secondary)" }}>
                    Go back to pick another meal, or check again after staff updates today&apos;s schedule.
                  </p>
                  <Link href="/" className="btn-secondary touch-target no-underline px-4 py-2 text-sm">
                    Choose Another Meal
                  </Link>
                </div>
              ) : (
                <>
                  {allSlotsEnded && (
                    <div
                      className="p-3.5 rounded-xl text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      style={{
                        background: "rgba(245,158,11,0.18)",
                        border: "1px solid rgba(251,191,36,0.45)",
                        color: "#fef3c7",
                      }}
                    >
                      <span>
                        All {MEAL_LABEL[meal]} time slots for {reservationDate} have ended. Choose another upcoming meal.
                      </span>
                      <Link
                        href="/"
                        className="btn-secondary touch-target no-underline px-3 py-1.5 text-xs justify-center shrink-0"
                      >
                        Pick Another Meal
                      </Link>
                    </div>
                  )}
                  <div className="flex flex-col gap-3">
                    {slots.map((slot) => {
                      const ended = clientNow
                        ? isSlotEnded(slot.endTime, reservationDate, clientNow)
                        : false;
                      return (
                        <SlotCard
                          key={slot.id}
                          slot={slot}
                          ended={ended}
                          selected={selectedSlot === slot.id}
                          onClick={() => {
                            setSelectedSlot(slot.id);
                            setError("");
                          }}
                        />
                      );
                    })}
                  </div>
                </>
              )}
            </section>

            {/* Step 2: Dish Selection (shown after choosing a time slot) */}
            {selectedSlot && (
              <section
                data-testid="dish-selection-section"
                className="animate-fade-up flex flex-col gap-3"
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="font-bold text-base text-white m-0">
                    2. Choose Your Dish ({reservationDate})
                  </h2>
                  <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    {MEAL_LABEL[meal]} Menu · 1 dish per reservation
                  </span>
                </div>

                {menuItems.length === 0 ? (
                  <div className="glass p-5 text-center flex flex-col items-center gap-3">
                    <p className="m-0 text-sm text-white font-semibold">
                      No dishes are published yet for {MEAL_LABEL[meal]} on {reservationDate}.
                    </p>
                    <p className="m-0 text-xs max-w-md" style={{ color: "var(--text-secondary)" }}>
                      Ask dining staff to add dishes in Menu Management, refresh to check for updates, or select another meal.
                    </p>
                    <div className="flex flex-wrap gap-2 justify-center">
                      <button
                        type="button"
                        className="btn-secondary touch-target px-4 py-2 text-sm"
                        onClick={() => {
                          setLoading(true);
                          setReloadTick((t) => t + 1);
                        }}
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        Refresh Menu
                      </button>
                      <Link href="/" className="btn-secondary touch-target no-underline px-4 py-2 text-sm">
                        Choose Another Meal
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    {allDishesSoldOut && (
                      <div
                        className="p-3.5 rounded-xl text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        style={{
                          background: "rgba(225,29,72,0.2)",
                          border: "1px solid rgba(251,113,133,0.5)",
                          color: "#ffe4e6",
                        }}
                      >
                        <span>
                          All dishes for {MEAL_LABEL[meal]} are currently sold out. You can check back after cancellations or pick another meal.
                        </span>
                        <Link
                          href="/"
                          className="btn-secondary touch-target no-underline px-3 py-1.5 text-xs justify-center shrink-0"
                        >
                          Switch Meal
                        </Link>
                      </div>
                    )}
                    <div className="flex flex-col gap-2.5">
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
                            onClick={
                              isSoldOut
                                ? undefined
                                : () => {
                                    setSelectedMenuItem(item.id);
                                    setError("");
                                  }
                            }
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "0.65rem",
                              padding: "1.125rem 1.25rem",
                              borderRadius: "1rem",
                              cursor: isSoldOut ? "not-allowed" : "pointer",
                              border: isSelected
                                ? "2px solid rgba(129,140,248,0.85)"
                                : isSoldOut
                                ? "2px solid rgba(251,113,133,0.35)"
                                : "2px solid rgba(255,255,255,0.14)",
                              background: isSelected
                                ? "rgba(99,102,241,0.22)"
                                : isSoldOut
                                ? "rgba(244,63,94,0.08)"
                                : "rgba(255,255,255,0.06)",
                              opacity: isSoldOut ? 0.72 : 1,
                              transition: "all 0.2s ease",
                              width: "100%",
                              minHeight: 44,
                              textAlign: "left",
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 min-w-0">
                                <UtensilsCrossed
                                  size={15}
                                  color={isSoldOut ? "#fecdd3" : "#c7d2fe"}
                                  className="shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="font-bold text-sm sm:text-base text-white break-words">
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

                            <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                              <span style={{ color: "var(--text-secondary)" }}>
                                {item.reserved} / {item.quota} reserved
                              </span>
                              <span
                                style={{
                                  fontWeight: 600,
                                  color: isSoldOut ? "#fecdd3" : "#a7f3d0",
                                }}
                              >
                                {isSoldOut
                                  ? "Sold out · choose another dish"
                                  : `${remaining} portions available`}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            )}

            {/* Step 3: Confirmation Summary showing Date, Time Slot, and Selected Dish */}
            {chosenSlotObj && chosenDishObj && (
              <section
                data-testid="reservation-summary"
                className="glass animate-fade-up p-4 sm:p-5 flex flex-col gap-3"
                style={{ border: "1px solid rgba(129,140,248,0.45)" }}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={17} color="#6ee7b7" aria-hidden="true" />
                  <h2 className="font-bold text-base text-white m-0">
                    3. Reservation Summary
                  </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="px-3.5 py-2.5 rounded-xl" style={{ background: "rgba(255,255,255,0.06)" }}>
                    <span className="flex items-center gap-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                      <Calendar size={12} aria-hidden="true" /> Date
                    </span>
                    <p data-testid="summary-date" className="mt-1 mb-0 text-white font-bold text-sm">
                      {reservationDate}
                    </p>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-xl" style={{ background: "rgba(255,255,255,0.06)" }}>
                    <span className="flex items-center gap-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                      <Clock size={12} aria-hidden="true" /> Time Slot
                    </span>
                    <p data-testid="summary-time" className="mt-1 mb-0 text-white font-bold text-sm">
                      {chosenSlotObj.startTime} – {chosenSlotObj.endTime}
                    </p>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-xl" style={{ background: "rgba(255,255,255,0.06)" }}>
                    <span className="flex items-center gap-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                      <UtensilsCrossed size={12} aria-hidden="true" /> Selected Dish
                    </span>
                    <p data-testid="summary-dish" className="mt-1 mb-0 text-indigo-200 font-bold text-sm break-words">
                      {chosenDishObj.name}
                    </p>
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        {!loading && (
          <button
            type="button"
            className="btn-primary touch-target w-full sm:w-auto sm:self-end justify-center"
            onClick={handleReserve}
            disabled={!selectedSlot || !selectedMenuItem || submitting}
            id="confirm-reservation"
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
