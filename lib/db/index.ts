import pg from "pg";
import type { TimeSlot, Reservation, Meal, MenuItem } from "../types.ts";
import {
  createSeedSlots,
  createSeedReservations,
  createSeedMenuItems,
  generateReservationId,
} from "../mockStore.ts";
import { getIstanbulToday, isSlotEnded } from "../time.ts";

const { Pool } = pg;

const CURRENT_SCHEMA_VERSION = 2;

type GlobalWithPg = typeof globalThis & {
  __dormDinePgPool?: pg.Pool;
  __dormDinePgInitPromise?: Promise<void>;
  __dormDinePgSchemaVersion?: number;
};

const g = globalThis as GlobalWithPg;

export function isPostgresConfigured(): boolean {
  if (process.env.DORMDINE_STORAGE === "memory" || process.env.DORMDINE_STORAGE === "file") {
    return false;
  }
  return (
    process.env.DORMDINE_STORAGE === "postgres" ||
    Boolean(process.env.DATABASE_URL) ||
    Boolean(process.env.POSTGRES_URL)
  );
}

export function getDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    "postgresql://localhost:5432/dormdine"
  );
}

export function getPgPool(): pg.Pool {
  if (!g.__dormDinePgPool) {
    const connectionString = getDatabaseUrl();
    g.__dormDinePgPool = new Pool({
      connectionString,
      max: 30, // Support 25+ concurrent requests
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
    });

    // Handle idle client errors
    g.__dormDinePgPool.on("error", (err) => {
      console.error("[PostgreSQL Pool Error]:", err);
    });
  }
  return g.__dormDinePgPool;
}

export async function closePgPool(): Promise<void> {
  if (g.__dormDinePgPool) {
    await g.__dormDinePgPool.end();
    g.__dormDinePgPool = undefined;
    g.__dormDinePgInitPromise = undefined;
  }
}

interface SlotRow {
  id: string;
  meal: string;
  start_time: string;
  end_time: string;
  capacity: number;
  booked: number;
  disabled: boolean;
}

interface MenuItemRow {
  id: string;
  meal: string;
  date: string;
  name: string;
  quota: number;
  reserved: number;
  available: boolean;
}

interface ReservationRow {
  id: string;
  student_name: string;
  student_id: string;
  slot_id: string;
  meal: string;
  start_time: string;
  end_time: string;
  date: string;
  status: "active" | "checked-in" | "cancelled";
  created_at: Date | string;
  menu_item_id?: string | null;
  menu_item_name?: string | null;
}

function mapRowToSlot(row: SlotRow): TimeSlot {
  return {
    id: row.id,
    meal: row.meal as Meal,
    startTime: row.start_time,
    endTime: row.end_time,
    capacity: Number(row.capacity),
    booked: Number(row.booked),
    disabled: Boolean(row.disabled),
  };
}

function mapRowToMenuItem(row: MenuItemRow): MenuItem {
  return {
    id: row.id,
    meal: row.meal as Meal,
    date: row.date,
    name: row.name,
    quota: Number(row.quota),
    reserved: Number(row.reserved),
    available: Boolean(row.available),
  };
}

function mapRowToReservation(row: ReservationRow): Reservation {
  return {
    id: row.id,
    studentName: row.student_name,
    studentId: row.student_id,
    slotId: row.slot_id,
    meal: row.meal as Meal,
    startTime: row.start_time,
    endTime: row.end_time,
    date: row.date,
    status: row.status,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
    menuItemId: row.menu_item_id ?? null,
    menuItemName: row.menu_item_name ?? null,
  };
}

export async function initPostgresSchema(): Promise<void> {
  if (
    g.__dormDinePgInitPromise &&
    g.__dormDinePgSchemaVersion === CURRENT_SCHEMA_VERSION
  ) {
    return g.__dormDinePgInitPromise;
  }

  g.__dormDinePgSchemaVersion = CURRENT_SCHEMA_VERSION;
  g.__dormDinePgInitPromise = (async () => {
    const pool = getPgPool();

    // 1. Create tables, backwards-compatible columns, and indexes if not exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS time_slots (
        id VARCHAR(32) PRIMARY KEY,
        meal VARCHAR(16) NOT NULL,
        start_time VARCHAR(8) NOT NULL,
        end_time VARCHAR(8) NOT NULL,
        capacity INTEGER NOT NULL CHECK (capacity > 0),
        booked INTEGER NOT NULL DEFAULT 0 CHECK (booked >= 0 AND booked <= capacity),
        disabled BOOLEAN NOT NULL DEFAULT FALSE
      );

      CREATE TABLE IF NOT EXISTS menu_items (
        id VARCHAR(32) PRIMARY KEY,
        meal VARCHAR(16) NOT NULL CHECK (meal IN ('breakfast', 'lunch', 'dinner')),
        date VARCHAR(16) NOT NULL,
        name VARCHAR(128) NOT NULL,
        quota INTEGER NOT NULL CHECK (quota > 0),
        reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= quota),
        available BOOLEAN NOT NULL DEFAULT TRUE
      );

      CREATE TABLE IF NOT EXISTS reservations (
        id VARCHAR(32) PRIMARY KEY,
        student_name VARCHAR(128) NOT NULL,
        student_id VARCHAR(32) NOT NULL,
        slot_id VARCHAR(32) NOT NULL REFERENCES time_slots(id) ON DELETE CASCADE,
        meal VARCHAR(16) NOT NULL,
        start_time VARCHAR(8) NOT NULL,
        end_time VARCHAR(8) NOT NULL,
        date VARCHAR(16) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'checked-in', 'cancelled')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        menu_item_id VARCHAR(32) REFERENCES menu_items(id) ON DELETE SET NULL,
        menu_item_name VARCHAR(128)
      );

      ALTER TABLE reservations ADD COLUMN IF NOT EXISTS menu_item_id VARCHAR(32) REFERENCES menu_items(id) ON DELETE SET NULL;
      ALTER TABLE reservations ADD COLUMN IF NOT EXISTS menu_item_name VARCHAR(128);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_student_meal_date
      ON reservations (student_id, meal, date)
      WHERE status = 'active';

      CREATE INDEX IF NOT EXISTS idx_reservations_slot_id ON reservations (slot_id);
      CREATE INDEX IF NOT EXISTS idx_reservations_status ON reservations (status);
      CREATE INDEX IF NOT EXISTS idx_time_slots_meal ON time_slots (meal);
      CREATE INDEX IF NOT EXISTS idx_menu_items_meal_date ON menu_items (meal, date);
    `);

    // 2. Seed slots & default reservations if time_slots is empty
    const slotCountRes = await pool.query("SELECT COUNT(*)::int AS count FROM time_slots");
    if (slotCountRes.rows[0].count === 0) {
      const seedSlots = createSeedSlots();
      for (const s of seedSlots) {
        await pool.query(
          `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [s.id, s.meal, s.startTime, s.endTime, s.capacity, s.booked, Boolean(s.disabled)]
        );
      }

      const seedReservations = createSeedReservations();
      for (const r of seedReservations) {
        await pool.query(
          `INSERT INTO reservations (id, student_name, student_id, slot_id, meal, start_time, end_time, date, status, created_at, menu_item_id, menu_item_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.studentName,
            r.studentId,
            r.slotId,
            r.meal,
            r.startTime,
            r.endTime,
            r.date,
            r.status,
            r.createdAt,
            r.menuItemId ?? null,
            r.menuItemName ?? null,
          ]
        );
      }
    }

    // 3. Seed sample menu items if menu_items is empty
    const menuCountRes = await pool.query("SELECT COUNT(*)::int AS count FROM menu_items");
    if (menuCountRes.rows[0].count === 0) {
      const seedMenus = createSeedMenuItems();
      for (const m of seedMenus) {
        await pool.query(
          `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [m.id, m.meal, m.date, m.name, m.quota, m.reserved, Boolean(m.available)]
        );
      }
    }
  })();

  return g.__dormDinePgInitPromise;
}

export async function pgResetDb(
  customSlots?: TimeSlot[],
  customReservations?: Reservation[],
  customMenuItems?: MenuItem[]
): Promise<void> {
  await initPostgresSchema();
  const pool = getPgPool();
  await pool.query("TRUNCATE TABLE reservations, menu_items, time_slots RESTART IDENTITY CASCADE");

  const slots = customSlots ?? createSeedSlots();
  for (const s of slots) {
    await pool.query(
      `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [s.id, s.meal, s.startTime, s.endTime, s.capacity, s.booked, Boolean(s.disabled)]
    );
  }

  const menuItems = customMenuItems ?? createSeedMenuItems();
  for (const m of menuItems) {
    await pool.query(
      `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [m.id, m.meal, m.date, m.name, m.quota, m.reserved, Boolean(m.available)]
    );
  }

  const reservations = customReservations ?? createSeedReservations();
  for (const r of reservations) {
    await pool.query(
      `INSERT INTO reservations (id, student_name, student_id, slot_id, meal, start_time, end_time, date, status, created_at, menu_item_id, menu_item_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        r.id,
        r.studentName,
        r.studentId,
        r.slotId,
        r.meal,
        r.startTime,
        r.endTime,
        r.date,
        r.status,
        r.createdAt,
        r.menuItemId ?? null,
        r.menuItemName ?? null,
      ]
    );
  }
}

// ─── Query Operations: Slots ─────────────────────────────────────────────────

export async function pgGetSlots(filter?: { meal?: Meal; includeDisabled?: boolean }): Promise<TimeSlot[]> {
  await initPostgresSchema();
  const pool = getPgPool();
  let query = "SELECT * FROM time_slots WHERE 1=1";
  const params: unknown[] = [];

  if (filter?.meal) {
    params.push(filter.meal);
    query += ` AND meal = $${params.length}`;
  }
  if (!filter?.includeDisabled) {
    query += " AND disabled = FALSE";
  }

  query += " ORDER BY id ASC";
  const res = await pool.query<SlotRow>(query, params);
  return res.rows.map(mapRowToSlot);
}

export async function pgGetSlotById(id: string): Promise<TimeSlot | null> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<SlotRow>("SELECT * FROM time_slots WHERE id = $1", [id]);
  if (res.rows.length === 0) return null;
  return mapRowToSlot(res.rows[0]);
}

export async function pgCreateSlot(slot: TimeSlot): Promise<TimeSlot> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<SlotRow>(
    `INSERT INTO time_slots (id, meal, start_time, end_time, capacity, booked, disabled)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [slot.id, slot.meal, slot.startTime, slot.endTime, slot.capacity, slot.booked, Boolean(slot.disabled)]
  );
  return mapRowToSlot(res.rows[0]);
}

export async function pgUpdateSlot(id: string, updates: Partial<TimeSlot>): Promise<TimeSlot | null> {
  await initPostgresSchema();
  const pool = getPgPool();
  const existing = await pgGetSlotById(id);
  if (!existing) return null;

  const capacity = updates.capacity ?? existing.capacity;
  const startTime = updates.startTime ?? existing.startTime;
  const endTime = updates.endTime ?? existing.endTime;
  const disabled = updates.disabled !== undefined ? updates.disabled : existing.disabled;

  const res = await pool.query<SlotRow>(
    `UPDATE time_slots
     SET capacity = $1, start_time = $2, end_time = $3, disabled = $4
     WHERE id = $5
     RETURNING *`,
    [capacity, startTime, endTime, disabled, id]
  );
  if (res.rows.length === 0) return null;
  return mapRowToSlot(res.rows[0]);
}

export async function pgDeleteSlot(id: string): Promise<TimeSlot | null> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<SlotRow>("DELETE FROM time_slots WHERE id = $1 RETURNING *", [id]);
  if (res.rows.length === 0) return null;
  return mapRowToSlot(res.rows[0]);
}

// ─── Query Operations: Menu Items ────────────────────────────────────────────

export async function pgGetMenuItems(filter?: {
  meal?: Meal;
  date?: string;
  includeUnavailable?: boolean;
}): Promise<MenuItem[]> {
  await initPostgresSchema();
  const pool = getPgPool();
  let query = "SELECT * FROM menu_items WHERE 1=1";
  const params: unknown[] = [];

  if (filter?.meal) {
    params.push(filter.meal);
    query += ` AND meal = $${params.length}`;
  }
  if (filter?.date) {
    params.push(filter.date);
    query += ` AND date = $${params.length}`;
  }
  if (!filter?.includeUnavailable) {
    query += " AND available = TRUE";
  }

  query += " ORDER BY date DESC, meal ASC, id ASC";
  const res = await pool.query<MenuItemRow>(query, params);
  return res.rows.map(mapRowToMenuItem);
}

export async function pgGetMenuItemById(id: string): Promise<MenuItem | null> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<MenuItemRow>("SELECT * FROM menu_items WHERE id = $1", [id]);
  if (res.rows.length === 0) return null;
  return mapRowToMenuItem(res.rows[0]);
}

export async function pgCreateMenuItem(item: MenuItem): Promise<MenuItem> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<MenuItemRow>(
    `INSERT INTO menu_items (id, meal, date, name, quota, reserved, available)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [item.id, item.meal, item.date, item.name, item.quota, item.reserved, Boolean(item.available)]
  );
  return mapRowToMenuItem(res.rows[0]);
}

export async function pgUpdateMenuItem(
  id: string,
  updates: Partial<Pick<MenuItem, "name" | "quota" | "available" | "meal" | "date">>
): Promise<TxResult<MenuItem>> {
  await initPostgresSchema();
  const pool = getPgPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const existingRes = await client.query<MenuItemRow>(
      "SELECT * FROM menu_items WHERE id = $1 FOR UPDATE",
      [id]
    );
    if (existingRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Menu item not found", status: 404 };
    }

    const existing = mapRowToMenuItem(existingRes.rows[0]);
    const name = updates.name !== undefined ? updates.name.trim() : existing.name;
    const quota = updates.quota !== undefined ? updates.quota : existing.quota;
    const available = updates.available !== undefined ? updates.available : existing.available;
    const meal = updates.meal ?? existing.meal;
    const date = updates.date ?? existing.date;

    if (!name) {
      await client.query("ROLLBACK");
      return { success: false, error: "Dish name cannot be empty", status: 400 };
    }
    if (!Number.isInteger(quota) || quota <= 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Portion quota must be a positive integer", status: 400 };
    }
    if (quota < existing.reserved) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: `Portion quota cannot be lower than already reserved portions (${existing.reserved})`,
        status: 400,
      };
    }

    const updatedRes = await client.query<MenuItemRow>(
      `UPDATE menu_items
       SET name = $1, quota = $2, available = $3, meal = $4, date = $5
       WHERE id = $6
       RETURNING *`,
      [name, quota, available, meal, date, id]
    );
    await client.query("COMMIT");
    return { success: true, data: mapRowToMenuItem(updatedRes.rows[0]), status: 200 };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function pgDeleteMenuItem(id: string): Promise<MenuItem | null> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<MenuItemRow>("DELETE FROM menu_items WHERE id = $1 RETURNING *", [id]);
  if (res.rows.length === 0) return null;
  return mapRowToMenuItem(res.rows[0]);
}

// ─── Query Operations: Reservations ──────────────────────────────────────────

export async function pgGetReservations(): Promise<Reservation[]> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<ReservationRow>("SELECT * FROM reservations ORDER BY created_at DESC");
  return res.rows.map(mapRowToReservation);
}

export async function pgGetReservationsByStudent(studentId: string): Promise<Reservation[]> {
  await initPostgresSchema();
  const pool = getPgPool();
  const res = await pool.query<ReservationRow>(
    "SELECT * FROM reservations WHERE student_id = $1 ORDER BY created_at DESC",
    [studentId]
  );
  return res.rows.map(mapRowToReservation);
}

export async function pgGetReservationById(id: string): Promise<Reservation | null> {
  await initPostgresSchema();
  const pool = getPgPool();
  const normId = id.trim().toUpperCase();
  const res = await pool.query<ReservationRow>(
    `SELECT * FROM reservations
     WHERE UPPER(id) = $1
        OR UPPER(id) = $2
        OR (LENGTH($1) = 6 AND UPPER(id) LIKE '%' || $1)
     LIMIT 1`,
    [normId, `RES${normId}`]
  );
  if (res.rows.length === 0) return null;
  return mapRowToReservation(res.rows[0]);
}

// ─── Atomic PostgreSQL Transactions (Slot Capacity + Dish Quota Control) ─────

export type TxResult<T> =
  | { success: true; data: T; status: number }
  | { success: false; error: string; status: number };

/**
 * Creates a reservation inside a single atomic PostgreSQL TRANSACTION.
 * Lock order (deadlock-free):
 *   1. student+meal+date advisory lock
 *   2. time_slots row lock (FOR UPDATE)
 *   3. menu_items row lock (FOR UPDATE)
 * Guarantees that both time-slot capacity and dish portion quota are validated
 * and incremented atomically; if either is exhausted, neither is modified.
 */
export async function pgCreateReservationTx(params: {
  studentName: string;
  studentId: string;
  slotId: string;
  menuItemId: string;
  date?: string;
}): Promise<TxResult<Reservation>> {
  await initPostgresSchema();
  const pool = getPgPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // 1. Read slot meal so we can acquire the student+meal+date advisory lock first
    const slotMealRes = await client.query<{ meal: string }>(
      "SELECT meal FROM time_slots WHERE id = $1",
      [params.slotId]
    );

    if (slotMealRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Slot not found", status: 404 };
    }

    const reservationDate = params.date || getIstanbulToday();
    const studentMealLockKey = `${params.studentId}:${slotMealRes.rows[0].meal}:${reservationDate}`;
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      studentMealLockKey,
    ]);

    // 2. Lock the target time_slot row exclusively
    const slotRes = await client.query<SlotRow>(
      "SELECT * FROM time_slots WHERE id = $1 FOR UPDATE",
      [params.slotId]
    );

    if (slotRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Slot not found", status: 404 };
    }

    const slot = mapRowToSlot(slotRes.rows[0]);

    if (slot.disabled) {
      await client.query("ROLLBACK");
      return { success: false, error: "This slot is currently disabled", status: 400 };
    }

    if (isSlotEnded(slot.endTime, reservationDate)) {
      await client.query("ROLLBACK");
      return { success: false, error: "This time slot has already ended", status: 400 };
    }

    if (slot.booked >= slot.capacity) {
      await client.query("ROLLBACK");
      return { success: false, error: "Slot is full", status: 409 };
    }

    // 3. Lock the target menu_item row exclusively and validate meal, date, availability, and quota
    const menuRes = await client.query<MenuItemRow>(
      "SELECT * FROM menu_items WHERE id = $1 FOR UPDATE",
      [params.menuItemId]
    );

    if (menuRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Menu item not found", status: 404 };
    }

    const menuItem = mapRowToMenuItem(menuRes.rows[0]);

    if (menuItem.meal !== slot.meal || menuItem.date !== reservationDate) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: "Selected dish is not offered for this meal and date",
        status: 400,
      };
    }

    if (!menuItem.available) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: "Selected dish is currently closed for sale",
        status: 400,
      };
    }

    if (menuItem.reserved >= menuItem.quota) {
      await client.query("ROLLBACK");
      return { success: false, error: "Selected dish is sold out", status: 409 };
    }

    // 4. Enforce max 1 active reservation per student per meal per day
    const existingRes = await client.query(
      `SELECT id FROM reservations
       WHERE student_id = $1 AND meal = $2 AND date = $3 AND status = 'active'
       FOR UPDATE`,
      [params.studentId, slot.meal, reservationDate]
    );

    if (existingRes.rows.length > 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "You already have a reservation for this meal", status: 409 };
    }

    // 5. Generate reservation ID and insert record with selected dish
    const newReservation: Reservation = {
      id: generateReservationId(),
      studentName: params.studentName,
      studentId: params.studentId,
      slotId: slot.id,
      meal: slot.meal,
      startTime: slot.startTime,
      endTime: slot.endTime,
      date: reservationDate,
      status: "active",
      createdAt: new Date().toISOString(),
      menuItemId: menuItem.id,
      menuItemName: menuItem.name,
    };

    await client.query(
      `INSERT INTO reservations (id, student_name, student_id, slot_id, meal, start_time, end_time, date, status, created_at, menu_item_id, menu_item_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        newReservation.id,
        newReservation.studentName,
        newReservation.studentId,
        newReservation.slotId,
        newReservation.meal,
        newReservation.startTime,
        newReservation.endTime,
        newReservation.date,
        newReservation.status,
        newReservation.createdAt,
        newReservation.menuItemId,
        newReservation.menuItemName,
      ]
    );

    // 6. Atomically increment BOTH slot booked counter and dish reserved counter
    await client.query(
      "UPDATE time_slots SET booked = booked + 1 WHERE id = $1",
      [slot.id]
    );
    await client.query(
      "UPDATE menu_items SET reserved = reserved + 1 WHERE id = $1",
      [menuItem.id]
    );

    await client.query("COMMIT");
    return { success: true, data: newReservation, status: 201 };
  } catch (err) {
    await client.query("ROLLBACK");
    if ((err as { code?: string }).code === "23505") {
      return { success: false, error: "You already have a reservation for this meal", status: 409 };
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Cancels a reservation inside an atomic PostgreSQL TRANSACTION.
 * Releases BOTH slot capacity and (when present) dish portion quota.
 * Legacy reservations without a menuItemId cancel cleanly without touching menu_items.
 */
export async function pgCancelReservationTx(
  id: string,
  ownerStudentId?: string
): Promise<TxResult<Reservation>> {
  await initPostgresSchema();
  const pool = getPgPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const normId = id.trim().toUpperCase();
    const resQuery = await client.query<ReservationRow>(
      `SELECT * FROM reservations
       WHERE UPPER(id) = $1
          OR UPPER(id) = $2
          OR (LENGTH($1) = 6 AND UPPER(id) LIKE '%' || $1)
       FOR UPDATE`,
      [normId, `RES${normId}`]
    );

    if (resQuery.rows.length === 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Reservation not found", status: 404 };
    }

    const reservation = mapRowToReservation(resQuery.rows[0]);

    if (ownerStudentId && reservation.studentId !== ownerStudentId) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: "Forbidden: you do not own this reservation",
        status: 403,
      };
    }

    if (reservation.status === "cancelled") {
      await client.query("ROLLBACK");
      return { success: false, error: "Reservation is already cancelled", status: 409 };
    }

    if (reservation.status === "checked-in") {
      await client.query("ROLLBACK");
      return { success: false, error: "Cannot cancel a checked-in reservation", status: 409 };
    }

    if (isSlotEnded(reservation.endTime, reservation.date)) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: "Cannot cancel a reservation after its time slot has ended",
        status: 400,
      };
    }

    // Release BOTH slot capacity and dish portion quota atomically if active
    if (reservation.status === "active") {
      await client.query(
        "UPDATE time_slots SET booked = GREATEST(booked - 1, 0) WHERE id = $1",
        [reservation.slotId]
      );
      if (reservation.menuItemId) {
        await client.query(
          "UPDATE menu_items SET reserved = GREATEST(reserved - 1, 0) WHERE id = $1",
          [reservation.menuItemId]
        );
      }
    }

    await client.query(
      "UPDATE reservations SET status = 'cancelled' WHERE id = $1",
      [reservation.id]
    );

    await client.query("COMMIT");
    reservation.status = "cancelled";
    return { success: true, data: reservation, status: 200 };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Checks in a student inside an atomic PostgreSQL TRANSACTION.
 * Supports both reservations with a selected dish and legacy reservations without one.
 */
export async function pgCheckInReservationTx(id: string): Promise<TxResult<Reservation>> {
  await initPostgresSchema();
  const pool = getPgPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const normId = id.trim().toUpperCase();
    const resQuery = await client.query<ReservationRow>(
      `SELECT * FROM reservations
       WHERE UPPER(id) = $1
          OR UPPER(id) = $2
          OR (LENGTH($1) = 6 AND UPPER(id) LIKE '%' || $1)
       FOR UPDATE`,
      [normId, `RES${normId}`]
    );

    if (resQuery.rows.length === 0) {
      await client.query("ROLLBACK");
      return { success: false, error: "Reservation not found", status: 404 };
    }

    const reservation = mapRowToReservation(resQuery.rows[0]);

    if (reservation.status === "checked-in") {
      await client.query("ROLLBACK");
      return { success: false, error: "Already checked in", status: 409 };
    }

    if (reservation.status === "cancelled") {
      await client.query("ROLLBACK");
      return { success: false, error: "Reservation is cancelled", status: 409 };
    }

    const today = getIstanbulToday();
    if (reservation.date > today) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: "Cannot check in a reservation scheduled for a future date",
        status: 400,
      };
    }

    if (isSlotEnded(reservation.endTime, reservation.date)) {
      await client.query("ROLLBACK");
      return {
        success: false,
        error: "Cannot check in an expired reservation",
        status: 400,
      };
    }

    await client.query(
      "UPDATE reservations SET status = 'checked-in' WHERE id = $1",
      [reservation.id]
    );

    await client.query("COMMIT");
    reservation.status = "checked-in";
    return { success: true, data: reservation, status: 200 };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
