"use client";
import { useEffect, useState, useSyncExternalStore, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import QRDisplay from "@/components/QRDisplay";
import { Reservation } from "@/lib/types";
import {
  getEffectiveReservationStatus,
  type EffectiveReservationStatus,
} from "@/lib/time";
import { parseApiResponse } from "@/lib/clientUtils";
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

function isQrEligibleStatus(status: EffectiveReservationStatus): boolean {
  return status === "active" || status === "checked-in";
}

export default function MyReservationsPage() {
  const router = useRouter();
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, () => true);

  const [student, setStudent] = useState<StudentIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [clientNow, setClientNow] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [verifiedQrReservation, setVerifiedQrReservation] = useState<Reservation | null>(null);
  const [tab, setTab] = useState<Tab>("active");
  const [showQR, setShowQR] = useState(false);
  const [actionError, setActionError] = useState("");
  const [swActive, setSwActive] = useState(false);
  const [hasCachedQrData, setHasCachedQrData] = useState(false);

  // Detect whether Service Worker is genuinely active (honest Offline QR badge)
  useEffect(() => {
    let active = true;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (active) {
          setSwActive(Boolean(reg?.active || navigator.serviceWorker.controller));
        }
      })
      .catch(() => {
        if (active) setSwActive(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadReservations = useCallback(
    async (studentId: string) => {
      const storageKey = `dormDineReservations_${studentId}`;
      try {
        const res = await fetch("/api/reservations?mine=true", { cache: "no-store" });
        if (res.status === 401) {
          setReservations([]);
          setSelectedId(null);
          setVerifiedQrReservation(null);
          setShowQR(false);
          router.replace("/login?next=%2Fmy-reservations");
          return;
        }
        const parsed = await parseApiResponse<Reservation[]>(
          res,
          "Unable to load your reservations."
        );
        if (parsed.ok && Array.isArray(parsed.data)) {
          setReservations(parsed.data);
          try {
            localStorage.setItem(storageKey, JSON.stringify(parsed.data));
            setHasCachedQrData(parsed.data.length > 0);
          } catch {
            setHasCachedQrData(false);
          }
          setLoading(false);
          return;
        }
        if (parsed.error) {
          setActionError(parsed.error);
        }
      } catch {
        // Offline fallback to student-scoped cache
        try {
          const cached = JSON.parse(localStorage.getItem(storageKey) || "[]");
          if (Array.isArray(cached)) {
            setReservations(cached);
            setHasCachedQrData(cached.length > 0);
          }
        } catch {
          setHasCachedQrData(false);
        }
      }
      setLoading(false);
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const syncSession = () => {
      fetch("/api/auth/student", { cache: "no-store" })
        .then((r) => r.json())
        .then((data) => {
          if (!active) return;
          if (!data.authenticated || !data.student) {
            setStudent(null);
            setReservations([]);
            setSelectedId(null);
            setVerifiedQrReservation(null);
            setShowQR(false);
            router.replace("/login?next=%2Fmy-reservations");
            return;
          }
          setStudent((prev) => {
            if (prev && prev.studentId !== data.student.studentId) {
              // Account switched: wipe in-memory reservation & QR state
              setReservations([]);
              setSelectedId(null);
              setVerifiedQrReservation(null);
              setShowQR(false);
            }
            return data.student;
          });
          setClientNow(new Date());
          setCheckingAuth(false);
          void loadReservations(data.student.studentId);
        })
        .catch(() => {
          if (active) {
            router.replace("/login?next=%2Fmy-reservations");
          }
        });
    };

    syncSession();
    window.addEventListener("dormDineStudentAuthChange", syncSession);
    return () => {
      active = false;
      window.removeEventListener("dormDineStudentAuthChange", syncSession);
    };
  }, [loadReservations, router]);

  // Only truly active (non-expired, non-cancelled, non-checked-in) records belong in Active tab
  const activeReservations = useMemo(
    () =>
      reservations.filter(
        (r) =>
          (clientNow ? getEffectiveReservationStatus(r, clientNow) : r.status) ===
          "active"
      ),
    [reservations, clientNow]
  );

  const selected = useMemo(() => {
    if (verifiedQrReservation && verifiedQrReservation.id === selectedId) {
      return verifiedQrReservation;
    }
    if (selectedId) {
      const found = reservations.find((r) => r.id === selectedId);
      if (found) return found;
    }
    return null;
  }, [reservations, selectedId, verifiedQrReservation]);

  // Never show QR panel if the selected reservation is cancelled or expired
  const selectedEffectiveStatus = selected
    ? clientNow
      ? getEffectiveReservationStatus(selected, clientNow)
      : selected.status
    : null;
  const qrPanelVisible =
    Boolean(selected) &&
    showQR &&
    selectedEffectiveStatus !== null &&
    isQrEligibleStatus(selectedEffectiveStatus);

  async function handleOpenQR(res: Reservation) {
    const initialStatus = getEffectiveReservationStatus(res);
    if (!isQrEligibleStatus(initialStatus)) {
      setShowQR(false);
      setSelectedId(null);
      setVerifiedQrReservation(null);
      return;
    }

    setActionError("");
    setSelectedId(res.id);

    if (isOnline) {
      try {
        const apiRes = await fetch(`/api/reservations/${encodeURIComponent(res.id)}`, {
          cache: "no-store",
        });
        if (apiRes.status === 401) {
          router.replace("/login?next=%2Fmy-reservations");
          return;
        }
        const parsed = await parseApiResponse<Reservation>(
          apiRes,
          "Unable to verify reservation QR."
        );
        if (!parsed.ok || !parsed.data) {
          setActionError(parsed.error || "You are not authorized to view this reservation.");
          setShowQR(false);
          setSelectedId(null);
          setVerifiedQrReservation(null);
          return;
        }

        const fresh = parsed.data;
        setReservations((prev) =>
          prev.map((item) => (item.id === fresh.id ? fresh : item))
        );

        const freshStatus = getEffectiveReservationStatus(fresh);
        if (!isQrEligibleStatus(freshStatus)) {
          setShowQR(false);
          setSelectedId(null);
          setVerifiedQrReservation(null);
          setActionError(
            freshStatus === "cancelled"
              ? "This reservation has been cancelled and its QR code is no longer valid."
              : "This reservation has expired and its QR code is no longer valid."
          );
          return;
        }

        setVerifiedQrReservation(fresh);
        setShowQR(true);
        return;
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
      const parsed = await parseApiResponse<{ success?: boolean }>(
        res,
        "Failed to cancel reservation."
      );
      if (!parsed.ok) {
        setActionError(parsed.error || "Failed to cancel reservation.");
        return;
      }
      if (selectedId === id || verifiedQrReservation?.id === id) {
        setShowQR(false);
        setSelectedId(null);
        setVerifiedQrReservation(null);
      }
      await loadReservations(student.studentId);
    } catch {
      setActionError("Unable to reach the server while cancelling your reservation.");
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
  const offlineQrAvailable = swActive && hasCachedQrData;

  const tabStyle = (t: Tab) => ({
    padding: "0.55rem 1.1rem",
    borderRadius: "0.625rem",
    fontWeight: tab === t ? 700 : 500,
    fontSize: "0.875rem",
    cursor: "pointer",
    minHeight: 44,
    border: tab === t ? "1px solid rgba(129,140,248,0.55)" : "1px solid rgba(255,255,255,0.1)",
    borderBottom: tab === t ? "2px solid #818cf8" : "1px solid rgba(255,255,255,0.1)",
    background: tab === t ? "rgba(99,102,241,0.26)" : "rgba(255,255,255,0.04)",
    color: tab === t ? "#ffffff" : "rgba(226,232,240,0.82)",
    transition: "all 0.2s ease",
    display: "inline-flex",
    alignItems: "center",
    gap: "0.4rem",
  });

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />

      <main className="flex-1 max-w-[960px] mx-auto w-full px-3.5 sm:px-5 py-6 sm:py-8 pb-16">
        {/* ── Header ── */}
        <div className="flex items-start justify-between mb-6 flex-wrap gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-extrabold text-2xl sm:text-3xl text-white m-0 tracking-tight">
                My Reservations
              </h1>
              {!isOnline ? (
                <span className="badge badge-expired" data-testid="offline-status-badge">
                  <WifiOff size={13} aria-hidden="true" />
                  {hasCachedQrData ? "Offline Mode · Cached QR Ready" : "Offline Mode"}
                </span>
              ) : offlineQrAvailable ? (
                <span className="badge badge-active" data-testid="offline-qr-badge">
                  <Wifi size={13} aria-hidden="true" />
                  Offline QR Enabled
                </span>
              ) : null}
            </div>
            <p className="text-sm mt-1.5 mb-0" style={{ color: "var(--text-secondary)" }}>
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
            className="btn-primary touch-target no-underline whitespace-nowrap w-full sm:w-auto justify-center"
          >
            <Plus size={15} aria-hidden="true" />
            New Reservation
          </Link>
        </div>

        {actionError && (
          <div role="alert" className="alert-error mb-4">
            {actionError}
          </div>
        )}

        {/* ── Tabs ── */}
        {reservations.length > 0 && (
          <div role="tablist" aria-label="Reservation filters" className="tabs-scroll mb-5">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "active"}
              style={tabStyle("active")}
              onClick={() => setTab("active")}
              id="tab-active-reservations"
            >
              <Clock size={14} aria-hidden="true" />
              Active
              {activeReservations.length > 0 && (
                <span
                  style={{
                    background: "rgba(99,102,241,0.45)",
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
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              style={tabStyle("all")}
              onClick={() => setTab("all")}
              id="tab-all-reservations"
            >
              <CalendarCheck size={14} aria-hidden="true" />
              All Reservations ({reservations.length})
            </button>
          </div>
        )}

        {/* ── Empty State ── */}
        {displayed.length === 0 ? (
          <div className="animate-fade-up flex flex-col items-center justify-center gap-5 py-14 px-4 text-center">
            {tab === "active" && reservations.length > 0 ? (
              <>
                <div
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: "1.5rem",
                    background: "rgba(99,102,241,0.16)",
                    border: "2px solid rgba(129,140,248,0.3)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <CheckCircle2 size={36} color="#a5b4fc" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-white text-lg font-bold m-0">
                    No active reservations
                  </p>
                  <p className="text-sm mt-1.5 mb-0" style={{ color: "var(--text-secondary)" }}>
                    Your previous reservations are checked in, expired, or cancelled.
                  </p>
                </div>
                <div className="flex gap-3 flex-wrap justify-center">
                  <Link href="/" className="btn-primary touch-target no-underline">
                    <Plus size={14} aria-hidden="true" />
                    New Reservation
                  </Link>
                  <button
                    type="button"
                    className="btn-secondary touch-target"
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
                    width: 92,
                    height: 92,
                    borderRadius: "2rem",
                    background: "rgba(255,255,255,0.06)",
                    border: "2px dashed rgba(255,255,255,0.18)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "2.4rem",
                  }}
                >
                  🍽️
                </div>
                <div>
                  <p className="text-white text-lg font-bold m-0">
                    No reservations yet
                  </p>
                  <p className="text-sm mt-1.5 mb-0 max-w-xs" style={{ color: "var(--text-secondary)" }}>
                    Reserve a cafeteria slot to skip the queue and get your QR code.
                  </p>
                </div>
                <Link
                  href="/"
                  className="btn-primary touch-target no-underline"
                  id="empty-state-reserve-btn"
                >
                  <UtensilsCrossed size={15} aria-hidden="true" />
                  Make My First Reservation
                </Link>
              </>
            )}
          </div>
        ) : (
          /* ── Responsive Content Grid: 1 col on mobile (QR below), 2 cols on desktop (>=md) ── */
          <div
            data-testid="my-reservations-layout"
            className={`grid grid-cols-1 gap-6 items-start ${
              qrPanelVisible ? "md:grid-cols-2" : ""
            }`}
          >
            {/* Reservation list */}
            <div className="flex flex-col gap-3 min-w-0">
              {displayed.map((res) => {
                const effectiveStatus = clientNow
                  ? getEffectiveReservationStatus(res, clientNow)
                  : res.status;
                const isSelected = selected?.id === res.id && qrPanelVisible;
                const isCheckedIn = effectiveStatus === "checked-in";
                const isCancelled = effectiveStatus === "cancelled";
                const isExpired = effectiveStatus === "expired";
                const canShowQR = isQrEligibleStatus(effectiveStatus);
                const canCancel = effectiveStatus === "active";

                const badgeClass = isCancelled
                  ? "badge badge-full"
                  : isExpired
                  ? "badge badge-expired"
                  : isCheckedIn
                  ? "badge badge-checked"
                  : "badge badge-active";

                const badgeLabel = isCancelled
                  ? "✕ Cancelled"
                  : isExpired
                  ? "⏱ Expired"
                  : isCheckedIn
                  ? "✓ Checked In"
                  : "● Active";

                return (
                  <div
                    key={res.id}
                    id={`reservation-item-${res.id}`}
                    data-status={effectiveStatus}
                    role={canShowQR ? "button" : undefined}
                    tabIndex={canShowQR ? 0 : undefined}
                    onClick={canShowQR ? () => void handleOpenQR(res) : undefined}
                    onKeyDown={
                      canShowQR
                        ? (e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              void handleOpenQR(res);
                            }
                          }
                        : undefined
                    }
                    className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-2xl transition-all w-full"
                    style={{
                      background: isSelected
                        ? "rgba(99,102,241,0.22)"
                        : "rgba(255,255,255,0.06)",
                      border: isSelected
                        ? "2px solid rgba(129,140,248,0.65)"
                        : "2px solid rgba(255,255,255,0.1)",
                      cursor: canShowQR ? "pointer" : "default",
                      boxSizing: "border-box",
                    }}
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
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
                          opacity: isCheckedIn || isCancelled || isExpired ? 0.65 : 1,
                        }}
                      >
                        {MEAL_EMOJI[res.meal]}
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-white m-0 text-sm sm:text-base">
                            {MEAL_LABEL[res.meal]}
                          </p>
                          <span className={badgeClass}>{badgeLabel}</span>
                        </div>
                        <p
                          className="text-xs sm:text-sm mt-1 mb-0"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {res.startTime} – {res.endTime} &nbsp;·&nbsp; {res.date}
                        </p>
                        {res.menuItemName && (
                          <p
                            data-testid={`my-res-dish-${res.id}`}
                            className="text-xs sm:text-sm mt-1 mb-0 font-semibold text-indigo-200 break-words"
                          >
                            Dish: {res.menuItemName}
                          </p>
                        )}
                        <p
                          className="text-xs mt-1 mb-0 font-mono tracking-wider"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {res.id}
                        </p>
                      </div>
                    </div>

                    {/* Actions (>=44x44px touch targets) */}
                    {(canShowQR || canCancel) && (
                      <div className="flex items-center justify-end gap-2 shrink-0 pt-1 sm:pt-0">
                        {canShowQR && (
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
                            className="touch-target inline-flex items-center justify-center gap-1.5 px-3 rounded-xl cursor-pointer text-xs font-semibold"
                            style={{
                              background: "rgba(99,102,241,0.22)",
                              border: "1px solid rgba(129,140,248,0.45)",
                              color: "#e0e7ff",
                            }}
                          >
                            <QrCode size={16} aria-hidden="true" />
                            <span className="sm:hidden">QR</span>
                          </button>
                        )}
                        {canCancel && (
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
                            className="touch-target inline-flex items-center justify-center gap-1.5 px-3 rounded-xl cursor-pointer text-xs font-semibold"
                            style={{
                              background: "rgba(225,29,72,0.2)",
                              border: "1px solid rgba(251,113,133,0.45)",
                              color: "#ffe4e6",
                            }}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                            <span className="sm:hidden">Cancel</span>
                          </button>
                        )}
                        <ChevronRight
                          size={16}
                          className="hidden sm:block"
                          color="rgba(226,232,240,0.4)"
                          aria-hidden="true"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* QR Panel: full-width below cards on mobile, sticky right column on desktop */}
            {qrPanelVisible && selected && (
              <div
                data-testid="my-reservations-qr-panel"
                className="animate-fade-up w-full md:sticky md:top-20"
              >
                <QRDisplay reservation={selected} />
                <button
                  type="button"
                  className="btn-secondary touch-target w-full mt-3 justify-center"
                  onClick={() => setShowQR(false)}
                  id="close-qr-btn"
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
