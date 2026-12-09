import type { NextRequest } from "next/server";
import { getAuthSession } from "../../../lib/auth.ts";
import { generateMenuItemId, getTodayDateString } from "../../../lib/mockStore.ts";
import {
  getDb,
  saveDb,
  isPostgresConfigured,
  pgGetMenuItems,
  pgCreateMenuItem,
} from "../../../lib/store.ts";
import type { Meal, MenuItem } from "../../../lib/types.ts";

const VALID_MEALS = new Set<Meal>(["breakfast", "lunch", "dinner"]);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const mealParam = url.searchParams.get("meal");
    const dateParam = url.searchParams.get("date");
    const includeUnavailable = url.searchParams.get("all") === "true";

    if (mealParam && !VALID_MEALS.has(mealParam as Meal)) {
      return Response.json({ error: "Invalid meal parameter" }, { status: 400 });
    }
    if (dateParam && !DATE_REGEX.test(dateParam)) {
      return Response.json(
        { error: "Invalid date format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }

    const meal = (mealParam as Meal | null) ?? undefined;
    const date = dateParam || (includeUnavailable ? undefined : getTodayDateString());

    if (isPostgresConfigured()) {
      const items = await pgGetMenuItems({
        meal,
        date,
        includeUnavailable,
      });
      return Response.json(items);
    }

    const db = await getDb();
    let items = Array.isArray(db.menuItems) ? db.menuItems : [];
    if (meal) {
      items = items.filter((m) => m.meal === meal);
    }
    if (date) {
      items = items.filter((m) => m.date === date);
    }
    if (!includeUnavailable) {
      items = items.filter((m) => m.available);
    }

    return Response.json(items);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load menu items";
    console.error("[GET /api/menu] Error:", err);
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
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

  let body: {
    meal?: unknown;
    date?: unknown;
    name?: unknown;
    quota?: unknown;
    available?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const meal = typeof body.meal === "string" ? body.meal.trim() : "";
  const date =
    typeof body.date === "string" && body.date.trim()
      ? body.date.trim()
      : getTodayDateString();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const quota = Number(body.quota);
  const available = typeof body.available === "boolean" ? body.available : true;

  if (!VALID_MEALS.has(meal as Meal)) {
    return Response.json(
      { error: "Invalid meal (must be breakfast, lunch, or dinner)" },
      { status: 400 }
    );
  }
  if (!DATE_REGEX.test(date)) {
    return Response.json(
      { error: "Invalid date format (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }
  if (!name) {
    return Response.json({ error: "Dish name is required" }, { status: 400 });
  }
  if (!Number.isInteger(quota) || quota <= 0) {
    return Response.json(
      { error: "Portion quota must be a positive integer" },
      { status: 400 }
    );
  }

  const newItem: MenuItem = {
    id: generateMenuItemId(meal),
    meal: meal as Meal,
    date,
    name,
    quota,
    reserved: 0,
    available,
  };

  try {
    if (isPostgresConfigured()) {
      const created = await pgCreateMenuItem(newItem);
      return Response.json(created, { status: 201 });
    }

    const db = await getDb();
    if (!Array.isArray(db.menuItems)) {
      db.menuItems = [];
    }
    db.menuItems.push(newItem);
    await saveDb();
    return Response.json(newItem, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save menu item";
    console.error("[POST /api/menu] Error:", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
