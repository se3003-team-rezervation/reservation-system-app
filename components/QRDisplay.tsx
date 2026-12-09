"use client";
import { QRCodeSVG } from "qrcode.react";
import { Reservation } from "@/lib/types";
import { CheckCircle2, Clock, UtensilsCrossed, Hash } from "lucide-react";

interface QRDisplayProps {
  reservation: Reservation;
}

const MEAL_LABEL: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

export default function QRDisplay({ reservation }: QRDisplayProps) {
  // Minimal QR payload: only the reservation ID required for server-verified staff check-in
  const qrValue = JSON.stringify({ id: reservation.id });
  const isCheckedIn = reservation.status === "checked-in";

  return (
    <div
      className="animate-fade-up w-full max-w-[420px] mx-auto p-5 sm:p-7 rounded-3xl flex flex-col items-center gap-5"
      style={{
        background: "rgba(255,255,255,0.08)",
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        border: "1px solid rgba(255,255,255,0.18)",
        boxSizing: "border-box",
      }}
    >
      {/* Header */}
      <div style={{ textAlign: "center" }}>
        <div style={{ position: "relative", display: "inline-block", marginBottom: "0.625rem" }}>
          <div
            className="pulse-ring"
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              background: isCheckedIn
                ? "rgba(99,102,241,0.35)"
                : "rgba(16,185,129,0.35)",
            }}
          />
          <CheckCircle2 size={48} color={isCheckedIn ? "#818cf8" : "#34d399"} />
        </div>
        <h2 style={{ fontWeight: 800, fontSize: "1.2rem", color: "white", margin: 0 }}>
          {isCheckedIn ? "Already Checked In" : "Reservation Confirmed!"}
        </h2>
        <p style={{ color: "rgba(226,232,240,0.82)", fontSize: "0.875rem", marginTop: "0.25rem", marginBottom: 0 }}>
          {isCheckedIn
            ? "Your meal entry has been verified by staff."
            : "Show this QR code or reservation ID at the entrance"}
        </p>
      </div>

      {/* QR Code */}
      <div
        data-testid="reservation-qr-container"
        data-qr-payload={qrValue}
        role="img"
        aria-label={`QR code for reservation ${reservation.id}`}
        className="p-3.5 sm:p-4 bg-white rounded-2xl flex items-center justify-center max-w-full"
        style={{
          boxShadow: "0 8px 32px rgba(0,0,0,0.32)",
        }}
      >
        <QRCodeSVG
          value={qrValue}
          size={192}
          level="H"
          includeMargin={false}
          style={{ width: "min(192px, 60vw)", height: "auto", maxWidth: "100%" }}
        />
      </div>

      {/* Reservation details */}
      <div
        style={{
          width: "100%",
          display: "flex",
          flexDirection: "column",
          gap: "0.5rem",
        }}
      >
        <DetailRow
          icon={<Hash size={14} />}
          label="Reservation ID"
          value={reservation.id}
          mono
          valueTestId="reservation-id"
        />
        <DetailRow
          icon={<UtensilsCrossed size={14} />}
          label="Meal"
          value={MEAL_LABEL[reservation.meal]}
        />
        {reservation.menuItemName && (
          <DetailRow
            icon={<UtensilsCrossed size={14} />}
            label="Selected Dish"
            value={reservation.menuItemName}
            valueTestId="reservation-dish"
          />
        )}
        <DetailRow
          icon={<Clock size={14} />}
          label="Time Slot"
          value={`${reservation.startTime} – ${reservation.endTime}`}
        />
        <DetailRow icon={<Clock size={14} />} label="Date" value={reservation.date} />
      </div>

      {/* Status badge */}
      <span
        className={isCheckedIn ? "badge badge-checked" : "badge badge-active"}
        style={{
          padding: "0.35rem 1.25rem",
          fontSize: "0.8125rem",
          fontWeight: 700,
          letterSpacing: "0.03em",
          textTransform: "uppercase",
        }}
      >
        {isCheckedIn ? "✓ Checked In" : "● Active"}
      </span>
    </div>
  );
}

function DetailRow({
  icon,
  label,
  value,
  mono = false,
  valueTestId,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
  valueTestId?: string;
}) {
  return (
    <div
      className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2 rounded-xl"
      style={{ background: "rgba(255,255,255,0.06)" }}
    >
      <div
        className="flex items-center gap-1.5 shrink-0"
        style={{
          color: "rgba(226,232,240,0.8)",
          fontSize: "0.8125rem",
        }}
      >
        {icon}
        {label}
      </div>
      <span
        data-testid={valueTestId}
        className="text-right break-words max-w-full"
        style={{
          color: "white",
          fontWeight: 600,
          fontSize: "0.875rem",
          fontFamily: mono ? "monospace" : "inherit",
          letterSpacing: mono ? "0.05em" : "inherit",
        }}
      >
        {value}
      </span>
    </div>
  );
}
