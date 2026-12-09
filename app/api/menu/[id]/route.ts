import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../../lib/auth.ts";
import {
  getDb,
  saveDb,
  withSlotLock,
  isPostgresConfigured,
  pgUpdateMenuItem,
  pgDeleteMenuItem,
} from "../../../../lib/store.ts";
import type { Meal } from "../../../../lib/types.ts";

const VALID_MEALS = new Set<Meal>(["breakfast", "lunch", "dinner"]);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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
      { error: "Forbidden: staff role required to manage menus" },
      { status: 403 }
    );
  }

  const { id } = await params;
  let body: {
    name?: unknown;
    quota?: unknown;
    available?: unknown;
    meal?: unknown;
    date?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const updates: {
    name?: string;
    quota?: number;
    available?: boolean;
    meal?: Meal;
    date?: string;
  } = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return Response.json({ error: "Dish name cannot be empty" }, { status: 400 });
    }
    updates.name = body.name.trim();
  }
  if (body.quota !== undefined) {
    const q = Number(body.quota);
    if (!Number.isInteger(q) || q <= 0) {
      return Response.json({ error: "Portion quota must be a positive integer" }, { status: 400 });
    }
    updates.quota = q;
  }
  if (body.available !== undefined) {
    if (typeof body.available !== "boolean") {
      return Response.json({ error: "available must be a boolean" }, { status: 400 });
    }
    updates.available = body.available;
  }
  if (body.meal !== undefined) {
    if (typeof body.meal !== "string" || !VALID_MEALS.has(body.meal as Meal)) {
      return Response.json({ error: "Invalid meal" }, { status: 400 });
    }
    updates.meal = body.meal as Meal;
  }
  if (body.date !== undefined) {
    if (typeof body.date !== "string" || !DATE_REGEX.test(body.date.trim())) {
      return Response.json({ error: "Invalid date format (expected YYYY-MM-DD)" }, { status: 400 });
    }
    updates.date = body.date.trim();
  }

  try {
    if (isPostgresConfigured()) {
      const result = await pgUpdateMenuItem(id, updates);
      if (!result.success) {
        return Response.json({ error: result.error }, { status: result.status });
      }
      return Response.json(result.data);
    }

    return await withSlotLock(`menu:${id}`, async () => {
      const db = await getDb();
      const item = (db.menuItems ?? []).find((m) => m.id === id);
      if (!item) {
        return Response.json({ error: "Menu item not found" }, { status: 404 });
      }

      if (updates.quota !== undefined && updates.quota < item.reserved) {
        return Response.json(
          {
            error: `Portion quota cannot be lower than already reserved portions (${item.reserved})`,
          },
          { status: 400 }
        );
      }

      if (updates.name !== undefined) item.name = updates.name;
      if (updates.quota !== undefined) item.quota = updates.quota;
      if (updates.available !== undefined) item.available = updates.available;
      if (updates.meal !== undefined) item.meal = updates.meal;
      if (updates.date !== undefined) item.date = updates.date;

      await saveDb();
      return Response.json(item);
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update menu item";
    console.error("[PATCH /api/menu/[id]] Error:", err);
    return Response.json({ error: message }, { status: 500 });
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
      { error: "Forbidden: staff role required to manage menus" },
      { status: 403 }
    );
  }

  const { id } = await params;

  try {
    if (isPostgresConfigured()) {
      const removed = await pgDeleteMenuItem(id);
      if (!removed) {
        return Response.json({ error: "Menu item not found" }, { status: 404 });
      }
      return Response.json({ success: true, removed });
    }

    return await withSlotLock(`menu:${id}`, async () => {
      const db = await getDb();
      const index = (db.menuItems ?? []).findIndex((m) => m.id === id);
      if (index === -1) {
        return Response.json({ error: "Menu item not found" }, { status: 404 });
      }
      const removed = db.menuItems.splice(index, 1)[0];
      await saveDb();
      return Response.json({ success: true, removed });
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to delete menu item";
    console.error("[DELETE /api/menu/[id]] Error:", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
