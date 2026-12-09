import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../lib/auth.ts";
import { generateReservationId } from "../../../lib/mockStore.ts";
import {
  getDb,
  saveDb,
  withSlotLock,
  isPostgresConfigured,
  pgCreateReservationTx,
  pgGetReservations,
  pgGetReservationsByStudent,
} from "../../../lib/store.ts";
import type { Reservation } from "../../../lib/types.ts";

export async function GET(request?: NextRequest) {
  const { student, isStaff } = getAuthSession(request);

  if (!student && !isStaff) {
    return Response.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  let mineOnly = false;
  if (request) {
    if (request.nextUrl?.searchParams) {
      mineOnly = request.nextUrl.searchParams.get("mine") === "true";
    } else if (request.url) {
      try {
        mineOnly = new URL(request.url).searchParams.get("mine") === "true";
      } catch {
        mineOnly = false;
      }
    }
  }

  if (mineOnly) {
    if (!student) {
      return Response.json(
        { error: "Forbidden: student role required" },
        { status: 403 }
      );
    }

    if (isPostgresConfigured()) {
      const own = await pgGetReservationsByStudent(student.studentId);
      return Response.json(own);
    }

    const db = await getDb();
    return Response.json(
      db.reservations.filter((r) => r.studentId === student.studentId)
    );
  }

  if (isStaff) {
    if (isPostgresConfigured()) {
      const all = await pgGetReservations();
      return Response.json(all);
    }
    const db = await getDb();
    return Response.json(db.reservations);
  }

  // Authenticated student without staff role sees only their own reservations
  if (isPostgresConfigured()) {
    const own = await pgGetReservationsByStudent(student!.studentId);
    return Response.json(own);
  }
  const db = await getDb();
  return Response.json(
    db.reservations.filter((r) => r.studentId === student!.studentId)
  );
}

export async function POST(request: NextRequest) {
  const { student, isStaff } = getAuthSession(request);

  if (!student && !isStaff) {
    return Response.json(
      { error: "Student authentication required" },
      { status: 401 }
    );
  }

  if (!student) {
    return Response.json(
      { error: "Forbidden: student role required to create a reservation" },
      { status: 403 }
    );
  }

  let body: { slotId?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid request payload" },
      { status: 400 }
    );
  }

  const slotId = typeof body.slotId === "string" ? body.slotId.trim() : "";
  if (!slotId) {
    return Response.json({ error: "Missing required field: slotId" }, { status: 400 });
  }

  // Always derive owner identity from the authenticated server session,
  // ignoring any studentName or studentId passed by the client.
  const studentName = student.studentName;
  const studentId = student.studentId;

  // ─── PostgreSQL Atomic Transaction Flow ─────────────────────────────────────
  if (isPostgresConfigured()) {
    const result = await pgCreateReservationTx({
      studentName,
      studentId,
      slotId,
    });

    if (!result.success) {
      return Response.json({ error: result.error }, { status: result.status });
    }

    return Response.json(result.data, { status: 201 });
  }

  // ─── Non-Postgres Fallback Flow ──────────────────────────────────────────────
  // Serialize by student first, then slot, to protect both the 1-per-meal rule and slot capacity
  return await withSlotLock(`student:${studentId}`, async () => {
    return await withSlotLock(slotId, async () => {
      const db = await getDb();
      const slot = db.slots.find((s) => s.id === slotId);
      if (!slot) {
        return Response.json({ error: "Slot not found" }, { status: 404 });
      }
      if (slot.disabled) {
        return Response.json(
          { error: "This slot is currently disabled" },
          { status: 400 }
        );
      }
      if (slot.booked >= slot.capacity) {
        return Response.json({ error: "Slot is full" }, { status: 409 });
      }

      // Check if student already has an active reservation for this meal/date
      const today = new Date().toISOString().split("T")[0];
      const existing = db.reservations.find(
        (r) =>
          r.studentId === studentId &&
          r.meal === slot.meal &&
          r.date === today &&
          r.status === "active"
      );
      if (existing) {
        return Response.json(
          { error: "You already have a reservation for this meal" },
          { status: 409 }
        );
      }

      const newReservation: Reservation = {
        id: generateReservationId(),
        studentName,
        studentId,
        slotId,
        meal: slot.meal,
        startTime: slot.startTime,
        endTime: slot.endTime,
        date: today,
        status: "active",
        createdAt: new Date().toISOString(),
      };

      db.reservations.push(newReservation);
      slot.booked += 1;
      await saveDb();

      return Response.json(newReservation, { status: 201 });
    });
  });
}
