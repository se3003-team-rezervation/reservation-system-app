import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../../lib/auth.ts";
import {
  getDb,
  saveDb,
  withSlotLock,
  isPostgresConfigured,
  pgUpdateSlot,
  pgDeleteSlot,
} from "../../../../lib/store.ts";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { student, isStaff } = getAuthSession(request);
  if (!student && !isStaff) {
    return Response.json({ error: "Staff authentication required" }, { status: 401 });
  }
  if (!isStaff) {
    return Response.json(
      { error: "Forbidden: staff role required to manage time slots" },
      { status: 403 }
    );
  }

  const { id } = await params;

  let body: {
    capacity?: unknown;
    startTime?: unknown;
    endTime?: unknown;
    disabled?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const updates: {
      capacity?: number;
      startTime?: string;
      endTime?: string;
      disabled?: boolean;
    } = {};

    if (typeof body.capacity === "number" && Number.isInteger(body.capacity) && body.capacity > 0) {
      updates.capacity = body.capacity;
    }
    if (typeof body.startTime === "string" && body.startTime.trim()) {
      updates.startTime = body.startTime.trim();
    }
    if (typeof body.endTime === "string" && body.endTime.trim()) {
      updates.endTime = body.endTime.trim();
    }
    if (typeof body.disabled === "boolean") {
      updates.disabled = body.disabled;
    }

    if (isPostgresConfigured()) {
      const updated = await pgUpdateSlot(id, updates);
      if (!updated) {
        return Response.json({ error: "Slot not found" }, { status: 404 });
      }
      return Response.json(updated);
    }

    const db = await getDb();
    const slot = db.slots.find((s) => s.id === id);

    if (!slot) {
      return Response.json({ error: "Slot not found" }, { status: 404 });
    }

    return await withSlotLock(id, async () => {
      if (updates.capacity !== undefined) {
        slot.capacity = updates.capacity;
      }
      if (updates.startTime !== undefined) {
        slot.startTime = updates.startTime;
      }
      if (updates.endTime !== undefined) {
        slot.endTime = updates.endTime;
      }
      if (updates.disabled !== undefined) {
        slot.disabled = updates.disabled;
      }

      await saveDb();
      return Response.json(slot);
    });
  } catch (err) {
    console.error("[PATCH /api/slots/[id]] Error:", err);
    return Response.json(
      { error: "Unable to update time slot right now." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { student, isStaff } = getAuthSession(request);
  if (!student && !isStaff) {
    return Response.json({ error: "Staff authentication required" }, { status: 401 });
  }
  if (!isStaff) {
    return Response.json(
      { error: "Forbidden: staff role required to manage time slots" },
      { status: 403 }
    );
  }

  const { id } = await params;

  try {
    if (isPostgresConfigured()) {
      const removed = await pgDeleteSlot(id);
      if (!removed) {
        return Response.json({ error: "Slot not found" }, { status: 404 });
      }
      return Response.json({ success: true, removed });
    }

    const db = await getDb();
    const index = db.slots.findIndex((s) => s.id === id);

    if (index === -1) {
      return Response.json({ error: "Slot not found" }, { status: 404 });
    }

    return await withSlotLock(id, async () => {
      const removed = db.slots.splice(index, 1)[0];
      await saveDb();
      return Response.json({ success: true, removed });
    });
  } catch (err) {
    console.error("[DELETE /api/slots/[id]] Error:", err);
    return Response.json(
      { error: "Unable to delete time slot right now." },
      { status: 500 }
    );
  }
}
