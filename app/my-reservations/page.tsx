"use client";
import { useEffect, useState, useSyncExternalStore, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import QRDisplay from "@/components/QRDisplay";
import { Reservation } from "@/lib/types";
import {
  CalendarCheck,
  Plus,
  Trash2,
  Clock,
  CheckCircle2,
  QrCode,
  ChevronRight,
  UtensilsCrossed,
  Wifi,
  WifiOff,
  Loader2,
} from "lucide-react";
import Link from "next/link";

const MEAL_LABEL: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

const MEAL_EMOJI: Record<string, string> = {
  breakfast: "☕",
  lunch: "🍽️",
  dinner: "🌙",
};

const MEAL_GRADIENT: Record<string, string> = {
  breakfast: "linear-gradient(135deg, #f59e0b, #d97706)",
  lunch: "linear-gradient(135deg, #10b981, #059669)",
  dinner: "linear-gradient(135deg, #6366f1, #4f46e5)",
};

type Tab = "active" | "all";

interface StudentIdentity {
  studentId: string;
  studentName: string;
}

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator !== "undefined" ? navigator.onLine : true;
}

export default function MyReservationsPage() {
  const router = useRouter();
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, () => true);

  const [student, setStudent] = useState<StudentIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [loading, setLoading] = useState(true);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [verifiedQrReservation, setVerifiedQrReservation] = useState<Reservation | null>(null);
  const [tab, setTab] = useState<Tab>("active");
  const [showQR, setShowQR] = useState(false);
  const [actionError, setActionError] = useState("");

  const loadReservations = useCallback(
    async (studentId: string) => {
      const storageKey = `dormDineReservations_${studentId}`;
      try {
        const res = await fetch("/api/reservations?mine=true");
        if (res.status === 401) {
          router.replace("/login?next=%2Fmy-reservations");
          return;
        }
        if (res.ok) {
          const data: Reservation[] = await res.json();
          setReservations(data);
          try {
            localStorage.setItem(storageKey, JSON.stringify(data));
          } catch {
            // ignore storage errors
          }
          setLoading(false);
          return;
        }
      } catch {
        // Offline fallback to student-scoped cache
        try {
          const cached = JSON.parse(localStorage.getItem(storageKey) || "[]");
          if (Array.isArray(cached)) {
            setReservations(cached);
          }
        } catch {
          // ignore
        }
      }
      setLoading(false);
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    fetch("/api/auth/student")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (!data.authenticated || !data.student) {
          router.replace("/login?next=%2Fmy-reservations");
          return;
        }
        setStudent(data.student);
        setCheckingAuth(false);
        void loadReservations(data.student.studentId);
      })
      .catch(() => {
        if (active) {
          router.replace("/login?next=%2Fmy-reservations");
        }
      });

    return () => {
      active = false;
    };
  }, [loadReservations, router]);

  const activeReservations = useMemo(
    () => reservations.filter((r) => r.status === "active"),
    [reservations]
  );

  const selected = useMemo(() => {
    if (verifiedQrReservation && verifiedQrReservation.id === selectedId) {
      return verifiedQrReservation;
    }
    if (selectedId) {
      const found = reservations.find((r) => r.id === selectedId);
      if (found) return found;
    }
    const latestActive = reservations.find((r) => r.status === "active");
    return latestActive ?? reservations[0] ?? null;
  }, [reservations, selectedId, verifiedQrReservation]);

  async function handleOpenQR(res: Reservation) {
    setActionError("");
    setSelectedId(res.id);

    if (isOnline) {
      try {
        const apiRes = await fetch(`/api/reservations/${encodeURIComponent(res.id)}`);
        if (apiRes.status === 401) {
          router.replace("/login?next=%2Fmy-reservations");
          return;
        }
        if (apiRes.status === 403) {
          setActionError("You are not authorized to view this reservation.");
          setShowQR(false);
          return;
        }
        if (apiRes.ok) {
          const fresh: Reservation = await apiRes.json();
          setVerifiedQrReservation(fresh);
          setReservations((prev) =>
            prev.map((item) => (item.id === fresh.id ? fresh : item))
          );
          setShowQR(true);
          return;
        }
      } catch {
        // Offline fallback below
      }
    }

    setVerifiedQrReservation(res);
    setShowQR(true);
  }

  async function removeReservation(id: string) {
    if (!student) return;
    setActionError("");
    try {
      const res = await fetch(`/api/reservations/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        router.replace("/login?next=%2Fmy-reservations");
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setActionError(errBody.error || "Failed to cancel reservation.");
        return;
      }
      if (selectedId === id) {
        setShowQR(false);
        setSelectedId(null);
        setVerifiedQrReservation(null);
      }
      await loadReservations(student.studentId);
    } catch {
      setActionError("Network error while cancelling reservation.");
    }
  }

  if (checkingAuth || loading || !student) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <Navbar />
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={32} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
        </div>
      </div>
    );
  }

  const displayed = tab === "active" ? activeReservations : reservations;

  const tabStyle = (t: Tab) => ({
    padding: "0.45rem 1.1rem",
    borderRadius: "0.625rem",
    fontWeight: tab === t ? 600 : 500,
    fontSize: "0.875rem",
    cursor: "pointer",
    border: tab === t ? "1px solid rgba(99,102,241,0.45)" : "1px solid transparent",
    background: tab === t ? "rgba(99,102,241,0.22)" : "transparent",
    color: tab === t ? "white" : "rgba(255,255,255,0.5)",
    transition: "all 0.2s ease",
    display: "flex",
    alignItems: "center",
    gap: "0.375rem",
  });

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />

      <main
        style={{
          flex: 1,
          maxWidth: 960,
          margin: "0 auto",
          width: "100%",
          padding: "2rem 1.25rem 4rem",
        }}
      >
        {/* ── Header ── */}
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            marginBottom: "1.75rem",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
              <h1
                style={{
                  fontWeight: 800,
                  fontSize: "1.875rem",
                  color: "white",
                  margin: 0,
                  letterSpacing: "-0.025em",
                }}
              >
                My Reservations
              </h1>
              {!isOnline ? (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.3rem 0.65rem",
                    borderRadius: "9999px",
                    background: "rgba(245,158,11,0.15)",
                    border: "1px solid rgba(245,158,11,0.35)",
                    color: "#fbbf24",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                  }}
                >
                  <WifiOff size={13} />
                  Offline Mode · Cached QR Ready
                </span>
              ) : (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.3rem 0.65rem",
                    borderRadius: "9999px",
                    background: "rgba(16,185,129,0.12)",
                    border: "1px solid rgba(16,185,129,0.25)",
                    color: "#6ee7b7",
                    fontSize: "0.75rem",
                    fontWeight: 500,
                  }}
                >
                  <Wifi size={13} />
                  Offline QR Enabled
                </span>
              )}
            </div>
            <p style={{ color: "rgba(255,255,255,0.45)", fontSize: "0.875rem", marginTop: "0.35rem" }}>
              {student.studentName} ({student.studentId}) &nbsp;·&nbsp;{" "}
              {activeReservations.length > 0
                ? `${activeReservations.length} active · ${reservations.length} total`
                : reservations.length > 0
                ? `${reservations.length} reservation(s) — none active`
                : "No reservations yet"}
            </p>
          </div>

          <Link
            href="/"
            id="new-reservation-btn"
            className="btn-primary"
            style={{ textDecoration: "none", whiteSpace: "nowrap" }}
          >
            <Plus size={15} />
            New Reservation
          </Link>
        </div>

        {actionError && (
          <div
            role="alert"
            style={{
              padding: "0.75rem 1rem",
              borderRadius: "0.75rem",
              background: "rgba(244,63,94,0.15)",
              border: "1px solid rgba(244,63,94,0.3)",
              color: "#fda4af",
              fontSize: "0.875rem",
              marginBottom: "1rem",
            }}
          >
            {actionError}
          </div>
        )}

        {/* ── Tabs ── */}
        {reservations.length > 0 && (
          <div style={{ display: "flex", gap: "0.3rem", marginBottom: "1.25rem" }}>
            <button
              style={tabStyle("active")}
              onClick={() => setTab("active")}
              id="tab-active-reservations"
            >
              <Clock size={13} />
              Active
              {activeReservations.length > 0 && (
                <span
                  style={{
                    background: "rgba(99,102,241,0.4)",
                    borderRadius: 9999,
                    padding: "0.05rem 0.45rem",
                    fontSize: "0.7rem",
                    fontWeight: 700,
                  }}
                >
                  {activeReservations.length}
                </span>
              )}
            </button>
            <button
              style={tabStyle("all")}
              onClick={() => setTab("all")}
              id="tab-all-reservations"
            >
              <CalendarCheck size={13} />
              All Reservations
            </button>
          </div>
        )}

        {/* ── Empty State ── */}
        {displayed.length === 0 ? (
          <div
            className="animate-fade-up"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "1.25rem",
              padding: "5rem 2rem",
              textAlign: "center",
            }}
          >
            {tab === "active" && reservations.length > 0 ? (
              <>
                <div
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: "1.5rem",
                    background: "rgba(99,102,241,0.12)",
                    border: "2px solid rgba(99,102,241,0.2)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <CheckCircle2 size={36} color="#818cf8" />
                </div>
                <div>
                  <p style={{ color: "white", fontSize: "1.0625rem", fontWeight: 700, margin: 0 }}>
                    No active reservations
                  </p>
                  <p style={{ color: "rgba(255,255,255,0.4)", fontSize: "0.875rem", marginTop: "0.4rem" }}>
                    All your reservations have been completed or cancelled.
                  </p>
                </div>
                <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center" }}>
                  <Link href="/" className="btn-primary" style={{ textDecoration: "none" }}>
                    <Plus size={14} />
                    New Reservation
                  </Link>
                  <button
                    className="btn-secondary"
                    onClick={() => setTab("all")}
                    id="view-all-btn"
                  >
                    View History
                  </button>
                </div>
              </>
            ) : (
              <>
                <div
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: "2rem",
                    background: "rgba(255,255,255,0.04)",
                    border: "2px dashed rgba(255,255,255,0.12)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "2.5rem",
                  }}
                >
                  🍽️
                </div>
                <div>
                  <p style={{ color: "white", fontSize: "1.0625rem", fontWeight: 700, margin: 0 }}>
                    No reservations yet
                  </p>
                  <p style={{ color: "rgba(255,255,255,0.4)", fontSize: "0.875rem", marginTop: "0.4rem", maxWidth: 300 }}>
                    Reserve a cafeteria slot to skip the queue and get your QR code.
                  </p>
                </div>
                <Link
                  href="/"
                  className="btn-primary"
                  id="empty-state-reserve-btn"
                  style={{ textDecoration: "none" }}
                >
                  <UtensilsCrossed size={15} />
                  Make My First Reservation
                </Link>
              </>
            )}
          </div>
        ) : (
          /* ── Content Grid ── */
          <div
            style={{
              display: "grid",
              gridTemplateColumns: selected && showQR ? "1fr 1fr" : "1fr",
              gap: "1.5rem",
              alignItems: "start",
            }}
          >
            {/* Reservation list */}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
              {displayed.map((res) => {
                const isSelected = selected?.id === res.id;
                const isCheckedIn = res.status === "checked-in";
                const isCancelled = res.status === "cancelled";

                return (
                  <div
                    key={res.id}
                    id={`reservation-item-${res.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleOpenQR(res)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void handleOpenQR(res);
                      }
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "1rem",
                      padding: "1rem 1.125rem",
                      borderRadius: "1rem",
                      background: isSelected && showQR
                        ? "rgba(99,102,241,0.18)"
                        : "rgba(255,255,255,0.05)",
                      border: isSelected && showQR
                        ? "2px solid rgba(99,102,241,0.5)"
                        : "2px solid rgba(255,255,255,0.08)",
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.2s ease",
                      width: "100%",
                      boxSizing: "border-box",
                    }}
                  >
                    {/* Meal icon */}
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: "0.75rem",
                        background: MEAL_GRADIENT[res.meal],
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "1.25rem",
                        flexShrink: 0,
                        opacity: isCheckedIn || isCancelled ? 0.6 : 1,
                      }}
                    >
                      {MEAL_EMOJI[res.meal]}
                    </div>

                    {/* Info */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                        <p style={{ fontWeight: 700, color: "white", margin: 0, fontSize: "0.9375rem" }}>
                          {MEAL_LABEL[res.meal]}
                        </p>
                        <span
                          className={
                            isCancelled
                              ? "badge badge-full"
                              : isCheckedIn
                              ? "badge badge-checked"
                              : "badge badge-active"
                          }
                        >
                          {isCancelled ? "✕ Cancelled" : isCheckedIn ? "✓ Checked In" : "● Active"}
                        </span>
                      </div>
                      <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "0.8125rem", margin: "0.2rem 0 0" }}>
                        {res.startTime} – {res.endTime} &nbsp;·&nbsp; {res.date}
                      </p>
                      {res.menuItemName && (
                        <p
                          data-testid={`my-res-dish-${res.id}`}
                          style={{ color: "#a5b4fc", fontSize: "0.8125rem", margin: "0.2rem 0 0", fontWeight: 600 }}
                        >
                          Dish: {res.menuItemName}
                        </p>
                      )}
                      <p
                        style={{
                          color: "rgba(255,255,255,0.3)",
                          fontSize: "0.72rem",
                          margin: "0.15rem 0 0",
                          fontFamily: "monospace",
                          letterSpacing: "0.04em",
                        }}
                      >
                        {res.id}
                      </p>
                    </div>

                    {/* Actions */}
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
                      <button
                        id={`show-qr-${res.id}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleOpenQR(res);
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void handleOpenQR(res);
                          }
                        }}
                        aria-label="Show QR code"
                        title="Show QR"
                        style={{
                          background: "rgba(99,102,241,0.15)",
                          border: "1px solid rgba(99,102,241,0.3)",
                          borderRadius: "0.5rem",
                          width: 30,
                          height: 30,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                          color: "#a5b4fc",
                          transition: "background 0.15s ease",
                        }}
                      >
                        <QrCode size={14} />
                      </button>
                      {!isCancelled && !isCheckedIn && (
                        <button
                          id={`remove-reservation-${res.id}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void removeReservation(res.id);
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              void removeReservation(res.id);
                            }
                          }}
                          aria-label="Cancel reservation"
                          title="Cancel reservation"
                          style={{
                            background: "rgba(244,63,94,0.1)",
                            border: "1px solid rgba(244,63,94,0.22)",
                            borderRadius: "0.5rem",
                            width: 30,
                            height: 30,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            color: "#fda4af",
                            transition: "background 0.15s ease",
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                      <ChevronRight size={15} color="rgba(255,255,255,0.2)" />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* QR Panel */}
            {selected && showQR && (
              <div className="animate-fade-up" style={{ position: "sticky", top: "5rem" }}>
                <QRDisplay reservation={selected} />
                <button
                  className="btn-secondary"
                  onClick={() => setShowQR(false)}
                  id="close-qr-btn"
                  style={{ width: "100%", marginTop: "0.75rem", justifyContent: "center" }}
                >
                  Close QR
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
