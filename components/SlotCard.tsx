"use client";
import { TimeSlot } from "@/lib/types";
import { Clock, Users } from "lucide-react";

interface SlotCardProps {
  slot: TimeSlot;
  selected: boolean;
  ended?: boolean;
  onClick: () => void;
}

export default function SlotCard({
  slot,
  selected,
  ended = false,
  onClick,
}: SlotCardProps) {
  const isFull = slot.booked >= slot.capacity;
  const isUnavailable = ended || isFull || Boolean(slot.disabled);
  const pct = Math.min(100, Math.round((slot.booked / slot.capacity) * 100));
  const available = Math.max(slot.capacity - slot.booked, 0);

  const fillColor = ended
    ? "#94a3b8"
    : pct >= 90
    ? "#f43f5e"
    : pct >= 60
    ? "#f59e0b"
    : "#10b981";

  const statusText = ended
    ? "Slot ended"
    : slot.disabled
    ? "Disabled"
    : isFull
    ? "No spots left"
    : `${available} available`;

  return (
    <button
      type="button"
      onClick={isUnavailable ? undefined : onClick}
      id={`slot-${slot.id}`}
      data-slot-ended={ended ? "true" : "false"}
      disabled={isUnavailable}
      aria-pressed={selected}
      aria-label={`${slot.startTime}–${slot.endTime}, ${statusText}`}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
        padding: "1.125rem 1.25rem",
        borderRadius: "1rem",
        cursor: isUnavailable ? "not-allowed" : "pointer",
        border: selected
          ? "2px solid rgba(129,140,248,0.85)"
          : ended
          ? "2px solid rgba(251,191,36,0.32)"
          : isUnavailable
          ? "2px solid rgba(251,113,133,0.35)"
          : "2px solid rgba(255,255,255,0.14)",
        background: selected
          ? "rgba(99,102,241,0.22)"
          : ended
          ? "rgba(148,163,184,0.08)"
          : isUnavailable
          ? "rgba(244,63,94,0.08)"
          : "rgba(255,255,255,0.06)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        opacity: isUnavailable ? 0.72 : 1,
        transform: selected ? "translateY(-2px)" : "translateY(0)",
        boxShadow: selected ? "0 8px 24px rgba(99,102,241,0.3)" : "none",
        transition: "all 0.2s ease",
        width: "100%",
        minHeight: 44,
        textAlign: "left",
      }}
    >
      {/* Time row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Clock size={15} style={{ color: "rgba(226,232,240,0.8)", flexShrink: 0 }} />
          <span style={{ fontWeight: 700, fontSize: "1rem", color: "white" }}>
            {slot.startTime} – {slot.endTime}
          </span>
        </div>
        {ended ? (
          <span className="badge badge-expired">Ended</span>
        ) : slot.disabled ? (
          <span className="badge badge-full">Disabled</span>
        ) : isFull ? (
          <span className="badge badge-full">Full</span>
        ) : selected ? (
          <span className="badge badge-active">Selected</span>
        ) : null}
      </div>

      {/* Progress bar */}
      <div>
        <div className="progress-bar">
          <div
            className="progress-fill"
            style={{ width: `${pct}%`, background: fillColor }}
          />
        </div>
      </div>

      {/* Capacity info */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <Users size={14} style={{ color: "rgba(226,232,240,0.75)" }} />
          <span style={{ fontSize: "0.8125rem", color: "rgba(226,232,240,0.82)" }}>
            {slot.booked} / {slot.capacity} booked
          </span>
        </div>
        <span
          style={{
            fontSize: "0.8125rem",
            fontWeight: 600,
            color: ended ? "#fde68a" : isUnavailable ? "#fecdd3" : "#a7f3d0",
          }}
        >
          {statusText}
        </span>
      </div>
    </button>
  );
}
