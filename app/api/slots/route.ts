import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../lib/auth.ts";
import {
  getDb,
  saveDb,
  isPostgresConfigured,
  pgGetSlots,
  pgCreateSlot,
} from "../../../lib/store.ts";
import type { Meal, TimeSlot } from "../../../lib/types.ts";

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const meal = url.searchParams.get("meal") as Meal | null;
    const includeDisabled = url.searchParams.get("all") === "true";

    if (isPostgresConfigured()) {
      const slots = await pgGetSlots({
        meal: meal ?? undefined,
        includeDisabled,
      });
      return Response.json(slots);
    }

    const db = await getDb();
    let result = db.slots;
    if (meal) {
      result = result.filter((s) => s.meal === meal);
    }
    if (!includeDisabled) {
      result = result.filter((s) => !s.disabled);
    }

    return Response.json(result);
  } catch (err) {
    console.error("[GET /api/slots] Error:", err);
    return Response.json(
      { error: "Unable to load time slots right now." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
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

  let body: { meal?: unknown; startTime?: unknown; endTime?: unknown; capacity?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const meal = typeof body.meal === "string" ? body.meal.trim() : "";
  const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
  const endTime = typeof body.endTime === "string" ? body.endTime.trim() : "";
  const capacity = Number(body.capacity);

  if (
    !["breakfast", "lunch", "dinner"].includes(meal) ||
    !startTime ||
    !endTime ||
    !Number.isInteger(capacity) ||
    capacity <= 0
  ) {
    return Response.json(
      { error: "Missing or invalid required fields (meal, startTime, endTime, capacity > 0)" },
      { status: 400 }
    );
  }

  const id = `${meal[0]}${Date.now().toString(36)}`;
  const newSlot: TimeSlot = {
    id,
    meal: meal as Meal,
    startTime,
    endTime,
    capacity,
    booked: 0,
    disabled: false,
  };

  try {
    if (isPostgresConfigured()) {
      const created = await pgCreateSlot(newSlot);
      return Response.json(created, { status: 201 });
    }

    const db = await getDb();
    db.slots.push(newSlot);
    await saveDb();

    return Response.json(newSlot, { status: 201 });
  } catch (err) {
    console.error("[POST /api/slots] Error:", err);
    return Response.json(
      { error: "Unable to create time slot right now." },
      { status: 500 }
    );
  }
}
