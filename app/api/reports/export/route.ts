import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../../lib/auth.ts";
import { getIstanbulToday } from "../../../../lib/time.ts";
import {
  getDb,
  isPostgresConfigured,
  pgGetSlots,
  pgGetReservations,
} from "../../../../lib/store.ts";

function escapeCsvField(field: unknown): string {
  if (field === null || field === undefined) return "";
  const str = String(field);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(request: NextRequest) {
  const { student, isStaff } = getAuthSession(request);
  if (!student && !isStaff) {
    return Response.json({ error: "Staff authentication required" }, { status: 401 });
  }
  if (!isStaff) {
    return Response.json(
      { error: "Forbidden: staff role required to export reports" },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "attendance";
    const today = getIstanbulToday();

    if (type === "slots" || type === "utilization") {
      const slots = isPostgresConfigured()
        ? await pgGetSlots({ includeDisabled: true })
        : (await getDb()).slots;

      // Slot utilization report
      const headers = [
        "Slot ID",
        "Meal",
        "Start Time",
        "End Time",
        "Capacity",
        "Booked",
        "Occupancy Rate",
        "Status",
      ];

      const rows = slots.map((slot) => {
        const rate = slot.capacity > 0 ? Math.round((slot.booked / slot.capacity) * 100) : 0;
        return [
          slot.id,
          slot.meal.toUpperCase(),
          slot.startTime,
          slot.endTime,
          slot.capacity,
          slot.booked,
          `${rate}%`,
          slot.disabled ? "DISABLED" : slot.booked >= slot.capacity ? "FULL" : "ACTIVE",
        ]
          .map(escapeCsvField)
          .join(",");
      });

      const csvContent = [headers.join(","), ...rows].join("\n");
      const filename = `dormdine-slot-utilization-${today}.csv`;

      return new Response(csvContent, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const reservations = isPostgresConfigured()
      ? await pgGetReservations()
      : (await getDb()).reservations;

    // Default: Attendance & Reservation Report
    const headers = [
      "Reservation ID",
      "Student Name",
      "Student ID",
      "Meal",
      "Date",
      "Slot Time",
      "Dish",
      "Status",
      "Created At",
    ];

    const rows = reservations.map((r) => {
      return [
        r.id,
        r.studentName,
        r.studentId,
        r.meal.toUpperCase(),
        r.date,
        `${r.startTime} - ${r.endTime}`,
        r.menuItemName ?? "",
        r.status.toUpperCase(),
        r.createdAt,
      ]
        .map(escapeCsvField)
        .join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\n");
    const filename = `dormdine-attendance-report-${today}.csv`;

    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[GET /api/reports/export] Error:", err);
    return Response.json(
      { error: "Unable to export report right now." },
      { status: 500 }
    );
  }
}
