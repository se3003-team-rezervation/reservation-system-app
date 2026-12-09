"use client";
import { useEffect, useState, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import SlotOccupancyBar from "@/components/SlotOccupancyBar";
import dynamic from "next/dynamic";
import { TimeSlot, Reservation, Meal } from "@/lib/types";
import { getIstanbulToday, getEffectiveReservationStatus } from "@/lib/time";
import { parseApiResponse } from "@/lib/clientUtils";
import {
  Camera,
  Search,
  CheckCircle2,
  XCircle,
  Users,
  BarChart3,
  Loader2,
  RefreshCw,
  Sliders,
  Plus,
  Trash2,
  Power,
  Volume2,
  VolumeX,
  X,
  Lock,
  KeyRound,
  LogOut,
  ShieldCheck,
  ArrowLeft,
  TrendingUp,
  Download,
  Printer,
  FileSpreadsheet,
  UtensilsCrossed,
} from "lucide-react";
import { soundFeedback } from "@/lib/audio";
import OccupancyAnalytics from "@/components/OccupancyAnalytics";
import StaffMenuManager from "@/components/StaffMenuManager";

const QRScanner = dynamic(() => import("@/components/QRScanner"), {
  ssr: false,
  loading: () => (
    <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-secondary)" }}>
      Loading scanner…
    </div>
  ),
});

type CheckResult = { success: boolean; message: string; reservation?: Reservation };
type StaffTab = "overview" | "analytics" | "checkin" | "slots" | "menu";

const MEAL_LABEL: Record<string, string> = {
  breakfast: "☕ Breakfast",
  lunch: "🍽️ Lunch",
  dinner: "🌙 Dinner",
};

const SHOW_DEV_PIN_HINT = process.env.NODE_ENV !== "production";

export default function StaffPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [clientNow, setClientNow] = useState<Date | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [scanning, setScanning] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [dataError, setDataError] = useState("");
  const [activeTab, setActiveTab] = useState<StaffTab>("overview");
  const [processing, setProcessing] = useState(false);
  const soundEnabled = useSyncExternalStore(
    soundFeedback.subscribe,
    soundFeedback.getSnapshot,
    () => true
  );

  const toggleSound = () => {
    const next = !soundEnabled;
    soundFeedback.setEnabled(next);
    if (next) {
      soundFeedback.playSuccess();
    }
  };

  // Check initial staff auth state and capture client clock outside prerender
  useEffect(() => {
    fetch("/api/auth/staff", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        setIsAuthenticated(Boolean(d.authenticated));
      })
      .catch(() => {
        setIsAuthenticated(false);
      })
      .finally(() => {
        setClientNow(new Date());
        setCheckingAuth(false);
      });
  }, []);

  async function handlePinSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!pinInput.trim()) {
      setPinError("Please enter your staff PIN.");
      return;
    }
    setAuthLoading(true);
    setPinError("");
    try {
      const res = await fetch("/api/auth/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const parsed = await parseApiResponse<{ success?: boolean }>(
        res,
        "Incorrect PIN. Access denied."
      );
      if (parsed.ok && parsed.data?.success) {
        setIsAuthenticated(true);
        setPinInput("");
        soundFeedback.playSuccess();
      } else {
        soundFeedback.playFailure();
        setPinError(parsed.error || "Incorrect PIN. Access denied.");
      }
    } catch {
      soundFeedback.playFailure();
      setPinError("Unable to connect to the server. Please check your connection.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleStaffLogout() {
    try {
      await fetch("/api/auth/staff", { method: "DELETE" });
    } catch {
      // ignore network error on lock
    }
    setIsAuthenticated(false);
    setPinInput("");
  }

  // Auto-dismiss notification after 8 seconds
  useEffect(() => {
    if (!checkResult) return;
    const t = setTimeout(() => {
      setCheckResult(null);
    }, 8000);
    return () => clearTimeout(t);
  }, [checkResult]);

  // New slot form state
  const [newMeal, setNewMeal] = useState<Meal>("breakfast");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [newCapacity, setNewCapacity] = useState(30);
  const [slotActionLoading, setSlotActionLoading] = useState(false);
  const [slotFeedback, setSlotFeedback] = useState<{ text: string; error?: boolean } | null>(null);

  const fetchData = useCallback(async () => {
    if (!isAuthenticated) return;
    setDataError("");
    try {
      const [slotsRes, resRes] = await Promise.all([
        fetch("/api/slots?all=true", { cache: "no-store" }),
        fetch("/api/reservations", { cache: "no-store" }),
      ]);
      if (resRes.status === 401 || resRes.status === 403) {
        setIsAuthenticated(false);
        return;
      }
      const [slotsParsed, resParsed] = await Promise.all([
        parseApiResponse<TimeSlot[]>(slotsRes, "Failed to load time slots"),
        parseApiResponse<Reservation[]>(resRes, "Failed to load reservations"),
      ]);
      if (slotsParsed.ok && Array.isArray(slotsParsed.data)) {
        setSlots(slotsParsed.data);
      } else if (slotsParsed.error) {
        setDataError(slotsParsed.error);
      }
      if (resParsed.ok && Array.isArray(resParsed.data)) {
        setReservations(resParsed.data);
      } else if (resParsed.error) {
        setDataError(resParsed.error);
      }
    } catch {
      setDataError("Unable to reach the server. Please check your connection and refresh.");
    } finally {
      setLoadingSlots(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    Promise.all([
      fetch("/api/slots?all=true", { cache: "no-store" }),
      fetch("/api/reservations", { cache: "no-store" }),
    ])
      .then(async ([slotsRes, resRes]) => {
        if (!active) return;
        if (resRes.status === 401 || resRes.status === 403) {
          setIsAuthenticated(false);
          return;
        }
        const [slotsParsed, resParsed] = await Promise.all([
          parseApiResponse<TimeSlot[]>(slotsRes, "Failed to load time slots"),
          parseApiResponse<Reservation[]>(resRes, "Failed to load reservations"),
        ]);
        if (!active) return;
        if (slotsParsed.ok && Array.isArray(slotsParsed.data)) {
          setSlots(slotsParsed.data);
        } else if (slotsParsed.error) {
          setDataError(slotsParsed.error);
        }
        if (resParsed.ok && Array.isArray(resParsed.data)) {
          setReservations(resParsed.data);
        } else if (resParsed.error) {
          setDataError(resParsed.error);
        }
      })
      .catch(() => {
        if (active) {
          setDataError("Unable to reach the server. Please check your connection and refresh.");
        }
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleRefresh = () => {
    setLoadingSlots(true);
    void fetchData();
  };

  async function handleCheckIn(reservationId: string) {
    setProcessing(true);
    try {
      const res = await fetch(`/api/reservations/${encodeURIComponent(reservationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "checked-in" }),
      });
      if (res.status === 401 || res.status === 403) {
        setIsAuthenticated(false);
        return;
      }
      const parsed = await parseApiResponse<Reservation>(res, "Check-in failed.");
      if (parsed.ok && parsed.data) {
        soundFeedback.playSuccess();
        setCheckResult({
          success: true,
          message: `Welcome, ${parsed.data.studentName}! (${parsed.data.studentId})`,
          reservation: parsed.data,
        });
        void fetchData();
      } else {
        soundFeedback.playFailure();
        setCheckResult({
          success: false,
          message: parsed.error || "Check-in failed.",
        });
      }
    } catch {
      soundFeedback.playFailure();
      setCheckResult({
        success: false,
        message: "Unable to connect to the server. Please try again.",
      });
    } finally {
      setProcessing(false);
    }
  }

  function handleQRScan(raw: string) {
    setScanning(false);
    try {
      const parsed = JSON.parse(raw);
      if (parsed.id) {
        void handleCheckIn(String(parsed.id));
      } else {
        soundFeedback.playFailure();
        setCheckResult({ success: false, message: "Invalid QR code format." });
      }
    } catch {
      // Raw reservation code fallback
      void handleCheckIn(raw.trim());
    }
  }

  function handleManualCheckIn() {
    const code = manualCode.trim().toUpperCase();
    if (!code) {
      soundFeedback.playFailure();
      setCheckResult({ success: false, message: "Please enter a reservation code." });
      return;
    }
    if (code.length < 3) {
      soundFeedback.playFailure();
      setCheckResult({ success: false, message: "Reservation code must be at least 3 characters." });
      return;
    }
    void handleCheckIn(code);
    setManualCode("");
  }

  async function handleCreateSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!newStart.trim() || !newEnd.trim() || newCapacity <= 0) {
      setSlotFeedback({ text: "Please enter valid start time, end time, and capacity.", error: true });
      return;
    }
    setSlotActionLoading(true);
    try {
      const res = await fetch("/api/slots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meal: newMeal,
          startTime: newStart.trim(),
          endTime: newEnd.trim(),
          capacity: Number(newCapacity),
        }),
      });
      const parsed = await parseApiResponse<TimeSlot>(res, "Failed to create slot");
      if (!parsed.ok) {
        setSlotFeedback({ text: parsed.error || "Failed to create slot.", error: true });
      } else {
        setSlotFeedback({ text: `Slot created successfully for ${MEAL_LABEL[newMeal]}!`, error: false });
        setNewStart("");
        setNewEnd("");
        await fetchData();
      }
    } catch {
      setSlotFeedback({ text: "Unable to connect to the server while creating slot.", error: true });
    } finally {
      setSlotActionLoading(false);
    }
  }

  async function handleToggleDisable(slotId: string, currentDisabled?: boolean) {
    setSlotActionLoading(true);
    try {
      const res = await fetch(`/api/slots/${encodeURIComponent(slotId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disabled: !currentDisabled }),
      });
      const parsed = await parseApiResponse<TimeSlot>(res, "Failed to update slot status");
      if (parsed.ok) {
        setSlotFeedback({ text: `Slot status updated (${!currentDisabled ? "Disabled" : "Enabled"}).`, error: false });
        await fetchData();
      } else {
        setSlotFeedback({ text: parsed.error || "Failed to update slot status.", error: true });
      }
    } catch {
      setSlotFeedback({ text: "Unable to connect to the server while updating slot.", error: true });
    } finally {
      setSlotActionLoading(false);
    }
  }

  async function handleUpdateCapacity(slotId: string, newCap: number) {
    if (newCap <= 0) return;
    try {
      const res = await fetch(`/api/slots/${encodeURIComponent(slotId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ capacity: newCap }),
      });
      const parsed = await parseApiResponse<TimeSlot>(res, "Failed to update slot capacity");
      if (parsed.ok) {
        await fetchData();
      } else if (parsed.error) {
        setSlotFeedback({ text: parsed.error, error: true });
      }
    } catch {
      setSlotFeedback({ text: "Unable to connect to the server while updating capacity.", error: true });
    }
  }

  async function handleDeleteSlot(slotId: string) {
    if (!confirm("Are you sure you want to delete this time slot?")) return;
    try {
      const res = await fetch(`/api/slots/${encodeURIComponent(slotId)}`, { method: "DELETE" });
      const parsed = await parseApiResponse<{ success?: boolean }>(res, "Failed to delete slot");
      if (parsed.ok) {
        setSlotFeedback({ text: "Slot deleted successfully.", error: false });
        await fetchData();
      } else {
        setSlotFeedback({ text: parsed.error || "Failed to delete slot.", error: true });
      }
    } catch {
      setSlotFeedback({ text: "Unable to connect to the server while deleting slot.", error: true });
    }
  }

  // Clear date scope (Europe/Istanbul) and data source separation
  const todayIstanbul = clientNow ? getIstanbulToday(clientNow) : "";
  const todaysReservations = todayIstanbul
    ? reservations.filter((r) => r.date === todayIstanbul)
    : [];
  const activeTodayCount = clientNow
    ? todaysReservations.filter(
        (r) => getEffectiveReservationStatus(r, clientNow) === "active"
      ).length
    : 0;
  const checkedInTodayCount = todaysReservations.filter(
    (r) => r.status === "checked-in"
  ).length;
  const totalBooked = slots.reduce((s, slot) => s + slot.booked, 0);
  const totalCapacity = slots.reduce((s, slot) => s + slot.capacity, 0);

  const tabStyle = (tab: StaffTab) => ({
    padding: "0.55rem 1.05rem",
    borderRadius: "0.625rem",
    fontWeight: activeTab === tab ? 700 : 500,
    fontSize: "0.875rem",
    cursor: "pointer",
    border: activeTab === tab ? "1px solid rgba(129,140,248,0.6)" : "1px solid rgba(255,255,255,0.1)",
    borderBottom: activeTab === tab ? "2px solid #818cf8" : "1px solid rgba(255,255,255,0.1)",
    background: activeTab === tab ? "rgba(99,102,241,0.26)" : "rgba(255,255,255,0.04)",
    color: activeTab === tab ? "#ffffff" : "rgba(226,232,240,0.82)",
    transition: "all 0.2s ease",
    display: "inline-flex",
    alignItems: "center",
    gap: "0.4rem",
  });

  if (checkingAuth) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <Navbar />
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={32} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-3.5 sm:px-5 py-8">
          <div
            className="glass animate-fade-up w-full max-w-[420px] p-6 sm:p-8 rounded-3xl text-center flex flex-col items-center gap-5"
            style={{ boxShadow: "0 20px 40px rgba(0,0,0,0.4)" }}
          >
            <div
              style={{
                width: 62,
                height: 62,
                borderRadius: "1.25rem",
                background: "linear-gradient(135deg, rgba(245,158,11,0.28), rgba(217,119,6,0.45))",
                border: "1px solid rgba(251,191,36,0.5)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 8px 24px rgba(245,158,11,0.22)",
              }}
            >
              <Lock size={28} color="#fde68a" aria-hidden="true" />
            </div>

            <div>
              <h1 className="font-extrabold text-2xl text-white m-0 tracking-tight">
                Staff Access
              </h1>
              <p className="text-sm mt-2 mb-0 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                Enter your staff authorization PIN to manage student check-ins, menus, and meal capacities.
              </p>
            </div>

            <form onSubmit={handlePinSubmit} className="w-full flex flex-col gap-4">
              <div>
                <input
                  id="staff-pin-input"
                  type="password"
                  inputMode="numeric"
                  placeholder="Enter Staff PIN"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  maxLength={20}
                  autoFocus
                  style={{
                    width: "100%",
                    padding: "0.875rem 1rem",
                    borderRadius: "0.875rem",
                    background: "rgba(255,255,255,0.08)",
                    border: pinError
                      ? "1px solid rgba(251,113,133,0.7)"
                      : "1px solid rgba(255,255,255,0.2)",
                    color: "white",
                    fontSize: "1.2rem",
                    textAlign: "center",
                    letterSpacing: "0.25em",
                    fontFamily: "monospace",
                    outline: "none",
                    boxSizing: "border-box",
                    minHeight: 48,
                  }}
                />
                {pinError && (
                  <div role="alert" className="alert-error mt-3 text-left">
                    {pinError}
                  </div>
                )}
              </div>

              <button
                type="submit"
                className="btn-primary touch-target w-full justify-center"
                id="staff-pin-submit-btn"
                disabled={authLoading || !pinInput.trim()}
              >
                {authLoading ? (
                  <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} />
                ) : (
                  <>
                    <KeyRound size={16} aria-hidden="true" />
                    <span>Unlock Staff Portal</span>
                  </>
                )}
              </button>
            </form>

            <div className="w-full pt-3 border-t border-white/10 flex flex-col gap-2.5">
              {SHOW_DEV_PIN_HINT && (
                <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                  Local development fallback PIN: <code className="text-indigo-200 font-bold">1234</code> (override via <code className="text-indigo-200">STAFF_PIN</code>)
                </p>
              )}
              <Link
                href="/"
                className="touch-target inline-flex items-center justify-center gap-1.5 text-sm no-underline font-medium"
                style={{ color: "#e0e7ff" }}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>Return to Student Dining</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Navbar />

      {scanning && (
        <QRScanner
          onScan={handleQRScan}
          onClose={() => setScanning(false)}
        />
      )}

      <main className="flex-1 max-w-[920px] mx-auto w-full px-3.5 sm:px-5 py-6 sm:py-8 pb-16 flex flex-col gap-6">
        {/* Header */}
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className="font-extrabold text-2xl sm:text-3xl text-white m-0 tracking-tight">
              Staff Panel
            </h1>
            <p className="text-sm mt-1 mb-0" style={{ color: "var(--text-secondary)" }}>
              Monitor slots, manage daily menus, and check in students ({todayIstanbul} · Europe/Istanbul)
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="badge badge-active">
              <ShieldCheck size={13} aria-hidden="true" />
              Staff Verified
            </span>
            <a
              href="/api/reports/export?type=attendance"
              download
              className="btn-secondary touch-target px-3 py-2 text-xs sm:text-sm no-underline"
              id="export-attendance-btn"
              title="Download daily student attendance report as CSV"
            >
              <Download size={14} color="#34d399" aria-hidden="true" />
              <span>Attendance CSV</span>
            </a>
            <a
              href="/api/reports/export?type=slots"
              download
              className="btn-secondary touch-target px-3 py-2 text-xs sm:text-sm no-underline"
              id="export-slots-btn"
              title="Download slot utilization and capacity report as CSV"
            >
              <FileSpreadsheet size={14} color="#a5b4fc" aria-hidden="true" />
              <span>Slots CSV</span>
            </a>
            <button
              type="button"
              className="btn-secondary touch-target px-3 py-2 text-xs sm:text-sm"
              onClick={() => window.print()}
              id="print-report-btn"
              title="Print report or save as PDF"
            >
              <Printer size={14} aria-hidden="true" />
              <span>PDF / Print</span>
            </button>
            <button
              type="button"
              className="btn-secondary touch-target px-3 py-2 text-xs sm:text-sm"
              onClick={handleStaffLogout}
              id="staff-logout-btn"
              title="Lock Staff Panel"
            >
              <LogOut size={14} aria-hidden="true" />
              <span>Lock</span>
            </button>
            <button
              type="button"
              className="btn-secondary touch-target px-3 py-2 text-xs sm:text-sm"
              onClick={handleRefresh}
              id="refresh-btn"
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {dataError && (
          <div role="alert" className="alert-error">
            {dataError}
          </div>
        )}

        {/* Stats cards with explicit date scope & data source */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {[
            {
              id: "stat-slot-occupancy",
              label: "Slot Occupancy (Booked)",
              value: `${totalBooked} / ${totalCapacity}`,
              source: "Slot counter · all configured meals",
              icon: Users,
              color: "#a5b4fc",
            },
            {
              id: "stat-active-today",
              label: "Active Today",
              value: String(activeTodayCount),
              source: `Live reservations · ${todayIstanbul}`,
              icon: BarChart3,
              color: "#6ee7b7",
            },
            {
              id: "stat-checkedin-today",
              label: "Checked In Today",
              value: String(checkedInTodayCount),
              source: `Verified entries · ${todayIstanbul}`,
              icon: CheckCircle2,
              color: "#818cf8",
            },
          ].map(({ id, label, value, source, icon: Icon, color }) => (
            <div
              key={id}
              data-testid={id}
              className="p-4 sm:p-5 rounded-2xl flex flex-col gap-1.5"
              style={{
                background: "rgba(255,255,255,0.07)",
                border: "1px solid rgba(255,255,255,0.14)",
              }}
            >
              <Icon size={18} color={color} aria-hidden="true" />
              <p className="font-extrabold text-2xl text-white m-0 leading-tight">
                {value}
              </p>
              <p className="text-sm font-semibold text-white m-0">{label}</p>
              <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                {source}
              </p>
            </div>
          ))}
        </div>

        {/* Single-row horizontally scrollable Tabs */}
        <div
          role="tablist"
          aria-label="Staff panel sections"
          data-testid="staff-tabs-row"
          className="tabs-scroll"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "overview"}
            onClick={() => setActiveTab("overview")}
            style={tabStyle("overview")}
            id="tab-overview"
          >
            <BarChart3 size={14} aria-hidden="true" />
            Slot Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "analytics"}
            onClick={() => setActiveTab("analytics")}
            style={tabStyle("analytics")}
            id="tab-analytics"
          >
            <TrendingUp size={14} aria-hidden="true" />
            Occupancy Analytics
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "checkin"}
            onClick={() => setActiveTab("checkin")}
            style={tabStyle("checkin")}
            id="tab-checkin"
          >
            <Camera size={14} aria-hidden="true" />
            Check-in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "slots"}
            onClick={() => setActiveTab("slots")}
            style={tabStyle("slots")}
            id="tab-slots"
          >
            <Sliders size={14} aria-hidden="true" />
            Slot Management
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "menu"}
            onClick={() => setActiveTab("menu")}
            style={tabStyle("menu")}
            id="tab-menu"
          >
            <UtensilsCrossed size={14} aria-hidden="true" />
            Menu Management
          </button>
        </div>

        {/* Overview Tab */}
        {activeTab === "overview" && (
          <div className="glass animate-fade-up p-4 sm:p-7">
            {loadingSlots ? (
              <div style={{ display: "flex", justifyContent: "center", padding: "2rem" }}>
                <Loader2 size={28} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
              </div>
            ) : (
              <SlotOccupancyBar slots={slots} />
            )}
          </div>
        )}

        {/* Analytics Tab */}
        {activeTab === "analytics" && (
          <OccupancyAnalytics slots={slots} reservations={reservations} />
        )}

        {/* Check-in Tab */}
        {activeTab === "checkin" && (
          <div className="flex flex-col gap-5 animate-fade-up">
            {/* QR Scan + Manual */}
            <div className="glass p-4 sm:p-7 flex flex-col gap-5">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <h2 className="font-bold text-base text-white m-0">
                  Check-in Student
                </h2>
                <button
                  type="button"
                  onClick={toggleSound}
                  id="sound-toggle-btn"
                  title={soundEnabled ? "Audio alerts enabled (Click to mute)" : "Audio alerts muted (Click to enable)"}
                  className="touch-target inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{
                    background: soundEnabled ? "rgba(99,102,241,0.24)" : "rgba(255,255,255,0.06)",
                    border: `1px solid ${soundEnabled ? "rgba(129,140,248,0.5)" : "rgba(255,255,255,0.16)"}`,
                    color: soundEnabled ? "#e0e7ff" : "var(--text-secondary)",
                  }}
                >
                  {soundEnabled ? <Volume2 size={14} color="#a5b4fc" /> : <VolumeX size={14} />}
                  <span>{soundEnabled ? "Audio On" : "Audio Muted"}</span>
                </button>
              </div>

              {/* Scan button */}
              <button
                type="button"
                className="btn-primary touch-target w-full sm:w-auto sm:self-start justify-center"
                onClick={() => { setCheckResult(null); setScanning(true); }}
                id="open-scanner-btn"
              >
                <Camera size={16} aria-hidden="true" />
                Scan QR Code
              </button>

              <div className="flex items-center gap-3">
                <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.14)" }} />
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                  or enter manually
                </span>
                <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.14)" }} />
              </div>

              {/* Manual entry */}
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  id="manual-code-input"
                  type="text"
                  placeholder="Enter reservation ID (e.g. RES001)"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleManualCheckIn(); }}
                  className="flex-1 min-w-0 px-4 py-3 rounded-xl text-white text-sm sm:text-base font-mono tracking-wider outline-none"
                  style={{
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid rgba(255,255,255,0.2)",
                    minHeight: 44,
                  }}
                />
                <button
                  type="button"
                  className="btn-primary touch-target justify-center px-5"
                  onClick={handleManualCheckIn}
                  disabled={!manualCode.trim() || processing}
                  id="manual-checkin-btn"
                >
                  {processing ? (
                    <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
                  ) : (
                    <>
                      <Search size={16} aria-hidden="true" />
                      <span>Verify</span>
                    </>
                  )}
                </button>
              </div>

              {/* Result Notification */}
              {checkResult && (
                <div
                  role="alert"
                  className="animate-fade-up p-4 sm:p-5 rounded-2xl flex items-start justify-between gap-3"
                  style={{
                    background: checkResult.success
                      ? "rgba(16,185,129,0.22)"
                      : "rgba(225,29,72,0.24)",
                    border: `1px solid ${checkResult.success ? "rgba(52,211,153,0.6)" : "rgba(251,113,133,0.65)"}`,
                  }}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {checkResult.success ? (
                      <CheckCircle2 size={24} color="#34d399" className="shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <XCircle size={24} color="#fb7185" className="shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-extrabold text-white m-0 text-base">
                          {checkResult.success ? "Check-in Successful!" : "Check-in Failed"}
                        </p>
                        <span
                          className={checkResult.success ? "badge badge-active" : "badge badge-full"}
                        >
                          {checkResult.success ? "CONFIRMED" : "REJECTED"}
                        </span>
                      </div>
                      <p className="text-sm mt-1.5 mb-0 text-slate-100 break-words">
                        {checkResult.message}
                      </p>
                      {checkResult.reservation && (
                        <div className="text-xs mt-1.5 text-slate-200">
                          <p className="m-0">
                            {MEAL_LABEL[checkResult.reservation.meal]} ·{" "}
                            {checkResult.reservation.startTime} – {checkResult.reservation.endTime} ·{" "}
                            {checkResult.reservation.studentId}
                          </p>
                          {checkResult.reservation.menuItemName && (
                            <p
                              data-testid="checkin-result-dish"
                              className="mt-1 mb-0 text-indigo-200 font-semibold"
                            >
                              Dish: {checkResult.reservation.menuItemName}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCheckResult(null)}
                    title="Dismiss alert"
                    aria-label="Dismiss alert"
                    className="touch-target inline-flex items-center justify-center rounded-lg cursor-pointer shrink-0"
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "rgba(226,232,240,0.8)",
                    }}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Recent reservations list */}
            <div className="glass p-4 sm:p-7">
              <h2 className="font-bold text-base text-white mt-0 mb-4">
                Recent Reservations ({reservations.length})
              </h2>
              {reservations.length === 0 ? (
                <p className="text-sm text-center py-6 m-0" style={{ color: "var(--text-secondary)" }}>
                  No reservations yet
                </p>
              ) : (
                <div className="flex flex-col gap-2.5 max-h-[360px] overflow-y-auto">
                  {[...reservations].map((res) => {
                    const effectiveStatus = clientNow
                      ? getEffectiveReservationStatus(res, clientNow)
                      : res.status;
                    const badgeClass =
                      effectiveStatus === "checked-in"
                        ? "badge badge-checked"
                        : effectiveStatus === "cancelled"
                        ? "badge badge-full"
                        : effectiveStatus === "expired"
                        ? "badge badge-expired"
                        : "badge badge-active";
                    const badgeText =
                      effectiveStatus === "checked-in"
                        ? "Checked In"
                        : effectiveStatus === "cancelled"
                        ? "Cancelled"
                        : effectiveStatus === "expired"
                        ? "Expired"
                        : "Active";

                    return (
                      <div
                        key={res.id}
                        data-testid={`staff-reservation-row-${res.id}`}
                        className="flex items-center justify-between flex-wrap gap-3 px-4 py-3 rounded-xl"
                        style={{
                          background: "rgba(255,255,255,0.05)",
                          border: "1px solid rgba(255,255,255,0.1)",
                        }}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white m-0 text-sm">
                            {res.studentName}
                            <span
                              className="font-normal ml-1.5 text-xs"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              ({res.studentId})
                            </span>
                          </p>
                          <p
                            className="text-xs mt-0.5 mb-0 font-mono"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {res.id} · {MEAL_LABEL[res.meal]} · {res.startTime}–{res.endTime} · {res.date}
                          </p>
                          {res.menuItemName && (
                            <p className="text-indigo-200 text-xs mt-1 mb-0 font-semibold">
                              Dish: {res.menuItemName}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={badgeClass}>{badgeText}</span>
                          {effectiveStatus === "active" && (
                            <button
                              type="button"
                              id={`checkin-btn-${res.id}`}
                              onClick={() => void handleCheckIn(res.id)}
                              disabled={processing}
                              className="touch-target px-3 rounded-xl text-xs font-semibold cursor-pointer"
                              style={{
                                background: "rgba(99,102,241,0.28)",
                                border: "1px solid rgba(129,140,248,0.5)",
                                color: "#e0e7ff",
                                cursor: processing ? "not-allowed" : "pointer",
                              }}
                            >
                              Check In
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Slot Management Tab */}
        {activeTab === "slots" && (
          <div className="flex flex-col gap-6 animate-fade-up">
            {/* Create New Slot Card */}
            <div className="glass p-4 sm:p-7">
              <div className="flex items-center gap-2 mb-1.5">
                <Plus size={18} color="#a5b4fc" aria-hidden="true" />
                <h2 className="font-bold text-lg text-white m-0">
                  Create New Time Slot
                </h2>
              </div>
              <p className="text-sm mt-0 mb-5" style={{ color: "var(--text-secondary)" }}>
                Add new dining slots dynamically without code changes.
              </p>

              <form onSubmit={handleCreateSlot} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-end">
                <div>
                  <label htmlFor="slot-meal-select" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
                    Meal
                  </label>
                  <select
                    id="slot-meal-select"
                    value={newMeal}
                    onChange={(e) => setNewMeal(e.target.value as Meal)}
                    className="w-full px-3 py-2.5 rounded-xl text-white text-sm min-h-[44px]"
                    style={{
                      background: "rgba(255,255,255,0.08)",
                      border: "1px solid rgba(255,255,255,0.2)",
                    }}
                  >
                    <option value="breakfast" style={{ background: "#1e1b4b" }}>Breakfast</option>
                    <option value="lunch" style={{ background: "#1e1b4b" }}>Lunch</option>
                    <option value="dinner" style={{ background: "#1e1b4b" }}>Dinner</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="slot-start-time" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
                    Start Time
                  </label>
                  <input
                    id="slot-start-time"
                    type="time"
                    value={newStart}
                    onChange={(e) => setNewStart(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 rounded-xl text-white text-sm min-h-[44px]"
                    style={{
                      background: "rgba(255,255,255,0.08)",
                      border: "1px solid rgba(255,255,255,0.2)",
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="slot-end-time" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
                    End Time
                  </label>
                  <input
                    id="slot-end-time"
                    type="time"
                    value={newEnd}
                    onChange={(e) => setNewEnd(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 rounded-xl text-white text-sm min-h-[44px]"
                    style={{
                      background: "rgba(255,255,255,0.08)",
                      border: "1px solid rgba(255,255,255,0.2)",
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="slot-capacity" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
                    Capacity
                  </label>
                  <input
                    id="slot-capacity"
                    type="number"
                    min="1"
                    max="500"
                    value={newCapacity}
                    onChange={(e) => setNewCapacity(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2.5 rounded-xl text-white text-sm min-h-[44px]"
                    style={{
                      background: "rgba(255,255,255,0.08)",
                      border: "1px solid rgba(255,255,255,0.2)",
                    }}
                  />
                </div>

                <button
                  type="submit"
                  disabled={slotActionLoading}
                  className="btn-primary touch-target w-full justify-center px-4 py-2.5 text-sm"
                  id="add-slot-submit-btn"
                >
                  <Plus size={15} aria-hidden="true" />
                  Add Slot
                </button>
              </form>

              {slotFeedback && (
                <div
                  role="status"
                  className={`mt-4 ${slotFeedback.error ? "alert-error" : "alert-success"}`}
                >
                  {slotFeedback.text}
                </div>
              )}
            </div>

            {/* Existing Slots List & Capacity Controls */}
            <div className="glass p-4 sm:p-7">
              <h2 className="font-bold text-lg text-white mt-0 mb-4">
                Current Slots &amp; Capacity Controls
              </h2>

              <div className="flex flex-col gap-5">
                {(["breakfast", "lunch", "dinner"] as Meal[]).map((mealKey) => {
                  const mealSlots = slots.filter((s) => s.meal === mealKey);
                  return (
                    <div key={mealKey}>
                      <h3 className="text-sm font-bold text-slate-100 mt-0 mb-2">
                        {MEAL_LABEL[mealKey]} ({mealSlots.length} slots)
                      </h3>

                      {mealSlots.length === 0 ? (
                        <p className="text-xs my-1" style={{ color: "var(--text-muted)" }}>
                          No slots configured for this meal.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {mealSlots.map((slot) => {
                            const isDisabled = Boolean(slot.disabled);
                            return (
                              <div
                                key={slot.id}
                                className="flex items-center justify-between flex-wrap gap-3 px-4 py-3 rounded-xl"
                                style={{
                                  background: isDisabled ? "rgba(244,63,94,0.08)" : "rgba(255,255,255,0.05)",
                                  border: isDisabled ? "1px solid rgba(251,113,133,0.35)" : "1px solid rgba(255,255,255,0.1)",
                                }}
                              >
                                <div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-sm text-white">
                                      {slot.startTime} – {slot.endTime}
                                    </span>
                                    <span className={isDisabled ? "badge badge-full" : "badge badge-active"}>
                                      {isDisabled ? "Disabled" : "Active"}
                                    </span>
                                  </div>
                                  <p className="text-xs mt-1 mb-0" style={{ color: "var(--text-secondary)" }}>
                                    {slot.booked} / {slot.capacity} booked &nbsp;·&nbsp; ID: {slot.id}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                  <div className="flex items-center gap-1.5">
                                    <label htmlFor={`cap-${slot.id}`} className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                      Cap:
                                    </label>
                                    <input
                                      id={`cap-${slot.id}`}
                                      type="number"
                                      min="1"
                                      max="500"
                                      defaultValue={slot.capacity}
                                      onBlur={(e) => void handleUpdateCapacity(slot.id, Number(e.target.value))}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          (e.target as HTMLInputElement).blur();
                                        }
                                      }}
                                      className="w-16 px-2 py-2 rounded-lg text-white text-xs text-center min-h-[44px]"
                                      style={{
                                        background: "rgba(255,255,255,0.08)",
                                        border: "1px solid rgba(255,255,255,0.2)",
                                      }}
                                    />
                                  </div>

                                  <button
                                    type="button"
                                    id={`toggle-disable-${slot.id}`}
                                    onClick={() => void handleToggleDisable(slot.id, slot.disabled)}
                                    title={isDisabled ? "Enable slot" : "Disable slot"}
                                    className="touch-target px-3 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                                    style={{
                                      background: isDisabled ? "rgba(16,185,129,0.22)" : "rgba(225,29,72,0.2)",
                                      border: isDisabled ? "1px solid rgba(52,211,153,0.45)" : "1px solid rgba(251,113,133,0.45)",
                                      color: isDisabled ? "#a7f3d0" : "#ffe4e6",
                                    }}
                                  >
                                    <Power size={13} aria-hidden="true" />
                                    {isDisabled ? "Enable" : "Disable"}
                                  </button>

                                  <button
                                    type="button"
                                    id={`delete-slot-${slot.id}`}
                                    onClick={() => void handleDeleteSlot(slot.id)}
                                    title="Delete slot"
                                    aria-label="Delete slot"
                                    className="touch-target inline-flex items-center justify-center rounded-xl cursor-pointer"
                                    style={{
                                      background: "rgba(255,255,255,0.08)",
                                      border: "1px solid rgba(255,255,255,0.18)",
                                      color: "var(--text-secondary)",
                                    }}
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Menu Management Tab */}
        {activeTab === "menu" && <StaffMenuManager defaultDate={todayIstanbul} />}
      </main>
    </div>
  );
}
