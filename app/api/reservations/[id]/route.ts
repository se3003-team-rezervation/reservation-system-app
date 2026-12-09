import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../../lib/auth.ts";
import { getIstanbulToday, isSlotEnded } from "../../../../lib/time.ts";
import {
  getDb,
  saveDb,
  withSlotLock,
  isPostgresConfigured,
  pgCancelReservationTx,
  pgCheckInReservationTx,
  pgGetReservationById,
} from "../../../../lib/store.ts";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  let body: { status?: "checked-in" | "cancelled" } = {};
  try {
    body = await request.json();
  } catch {
    // If no body provided, defaults to check-in
  }

  const targetStatus = body.status ?? "checked-in";
  const { student, isStaff } = getAuthSession(request);

  if (targetStatus === "cancelled") {
    if (!student && !isStaff) {
      return Response.json(
        { error: "Student authentication required" },
        { status: 401 }
      );
    }
    if (!student) {
      return Response.json(
        { error: "Forbidden: student role required to cancel a reservation" },
        { status: 403 }
      );
    }

    if (isPostgresConfigured()) {
      const result = await pgCancelReservationTx(id, student.studentId);
      if (!result.success) {
        return Response.json({ error: result.error }, { status: result.status });
      }
      return Response.json(result.data);
    }

    const normId = id.trim().toUpperCase();
    const db = await getDb();
    const reservation = db.reservations.find((r) => {
      const rId = r.id.toUpperCase();
      return (
        rId === normId ||
        rId === `RES${normId}` ||
        (normId.length === 6 && rId.endsWith(normId))
      );
    });

    if (!reservation) {
      return Response.json({ error: "Reservation not found" }, { status: 404 });
    }
    if (reservation.studentId !== student.studentId) {
      return Response.json(
        { error: "Forbidden: you do not own this reservation" },
        { status: 403 }
      );
    }
    if (reservation.status === "cancelled") {
      return Response.json(
        { error: "Reservation is already cancelled" },
        { status: 409 }
      );
    }
    if (reservation.status === "checked-in") {
      return Response.json(
        { error: "Cannot cancel a checked-in reservation" },
        { status: 409 }
      );
    }
    if (isSlotEnded(reservation.endTime, reservation.date)) {
      return Response.json(
        { error: "Cannot cancel a reservation after its time slot has ended" },
        { status: 400 }
      );
    }

    return await withSlotLock(reservation.slotId, async () => {
      if (reservation.status === "active") {
        const slot = db.slots.find((s) => s.id === reservation.slotId);
        if (slot && slot.booked > 0) {
          slot.booked -= 1;
        }
        if (reservation.menuItemId) {
          const menuItem = db.menuItems.find((m) => m.id === reservation.menuItemId);
          if (menuItem && menuItem.reserved > 0) {
            menuItem.reserved -= 1;
          }
        }
      }
      reservation.status = "cancelled";
      await saveDb();
      return Response.json(reservation);
    });
  }

  // ─── Check-in requires authenticated staff role ────────────────────────────
  if (!student && !isStaff) {
    return Response.json(
      { error: "Staff authentication required" },
      { status: 401 }
    );
  }
  if (!isStaff) {
    return Response.json(
      { error: "Forbidden: staff role required for check-in" },
      { status: 403 }
    );
  }

  // ─── PostgreSQL Transaction Flow ───────────────────────────────────────────
  if (isPostgresConfigured()) {
    const result = await pgCheckInReservationTx(id);
    if (!result.success) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json(result.data);
  }

  // ─── Non-Postgres Fallback Flow ────────────────────────────────────────────
  const normId = id.trim().toUpperCase();
  const db = await getDb();
  const reservation = db.reservations.find((r) => {
    const rId = r.id.toUpperCase();
    return (
      rId === normId ||
      rId === `RES${normId}` ||
      (normId.length === 6 && rId.endsWith(normId))
    );
  });

  if (!reservation) {
    return Response.json({ error: "Reservation not found" }, { status: 404 });
  }

  if (reservation.status === "checked-in") {
    return Response.json({ error: "Already checked in" }, { status: 409 });
  }

  if (reservation.status === "cancelled") {
    return Response.json({ error: "Reservation is cancelled" }, { status: 409 });
  }

  const today = getIstanbulToday();
  if (reservation.date > today) {
    return Response.json(
      { error: "Cannot check in a reservation scheduled for a future date" },
      { status: 400 }
    );
  }

  if (isSlotEnded(reservation.endTime, reservation.date)) {
    return Response.json(
      { error: "Cannot check in an expired reservation" },
      { status: 400 }
    );
  }

  reservation.status = "checked-in";
  await saveDb();
  return Response.json(reservation);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { student, isStaff } = getAuthSession(request);

  if (!student && !isStaff) {
    return Response.json(
      { error: "Student authentication required" },
      { status: 401 }
    );
  }
  if (!student) {
    return Response.json(
      { error: "Forbidden: student role required to cancel a reservation" },
      { status: 403 }
    );
  }

  const { id } = await params;

  // ─── PostgreSQL Transaction Flow ───────────────────────────────────────────
  if (isPostgresConfigured()) {
    const result = await pgCancelReservationTx(id, student.studentId);
    if (!result.success) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({
      success: true,
      message: "Reservation cancelled and quota released",
      reservation: result.data,
    });
  }

  // ─── Non-Postgres Fallback Flow ────────────────────────────────────────────
  const normId = id.trim().toUpperCase();
  const db = await getDb();
  const reservation = db.reservations.find((r) => {
    const rId = r.id.toUpperCase();
    return (
      rId === normId ||
      rId === `RES${normId}` ||
      (normId.length === 6 && rId.endsWith(normId))
    );
  });

  if (!reservation) {
    return Response.json({ error: "Reservation not found" }, { status: 404 });
  }

  if (reservation.studentId !== student.studentId) {
    return Response.json(
      { error: "Forbidden: you do not own this reservation" },
      { status: 403 }
    );
  }

  if (reservation.status === "cancelled") {
    return Response.json(
      { error: "Reservation is already cancelled" },
      { status: 409 }
    );
  }

  if (reservation.status === "checked-in") {
    return Response.json(
      { error: "Cannot cancel a checked-in reservation" },
      { status: 409 }
    );
  }

  if (isSlotEnded(reservation.endTime, reservation.date)) {
    return Response.json(
      { error: "Cannot cancel a reservation after its time slot has ended" },
      { status: 400 }
    );
  }

  return await withSlotLock(reservation.slotId, async () => {
    // Automatic quota release: decrement BOTH slot booking and dish portion quota if active
    if (reservation.status === "active") {
      const slot = db.slots.find((s) => s.id === reservation.slotId);
      if (slot && slot.booked > 0) {
        slot.booked -= 1;
      }
      if (reservation.menuItemId) {
        const menuItem = db.menuItems.find((m) => m.id === reservation.menuItemId);
        if (menuItem && menuItem.reserved > 0) {
          menuItem.reserved -= 1;
        }
      }
    }

    reservation.status = "cancelled";
    await saveDb();

    return Response.json({
      success: true,
      message: "Reservation cancelled and quota released",
      reservation,
    });
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { student, isStaff } = getAuthSession(request);

  if (!student && !isStaff) {
    return Response.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  const { id } = await params;

  // ─── PostgreSQL Flow ───────────────────────────────────────────────────────
  let reservation = null;
  if (isPostgresConfigured()) {
    reservation = await pgGetReservationById(id);
  } else {
    const normId = id.trim().toUpperCase();
    const db = await getDb();
    reservation =
      db.reservations.find((r) => {
        const rId = r.id.toUpperCase();
        return (
          rId === normId ||
          rId === `RES${normId}` ||
          (normId.length === 6 && rId.endsWith(normId))
        );
      }) ?? null;
  }

  if (!reservation) {
    return Response.json({ error: "Reservation not found" }, { status: 404 });
  }

  if (!isStaff && reservation.studentId !== student?.studentId) {
    return Response.json(
      { error: "Forbidden: you do not own this reservation" },
      { status: 403 }
    );
  }

  return Response.json(reservation);
}
