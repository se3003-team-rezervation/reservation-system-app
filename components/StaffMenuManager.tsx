"use client";
import { useCallback, useEffect, useState } from "react";
import type { Meal, MenuItem } from "@/lib/types";
import {
  Plus,
  Power,
  Save,
  Trash2,
  UtensilsCrossed,
  Loader2,
  Calendar,
} from "lucide-react";

const MEAL_LABEL: Record<Meal, string> = {
  breakfast: "☕ Breakfast",
  lunch: "🍽️ Lunch",
  dinner: "🌙 Dinner",
};

function todayString(): string {
  return new Date().toISOString().split("T")[0];
}

async function parseApiResponse<T>(
  res: Response,
  fallbackMessage: string
): Promise<{ ok: boolean; data: T | null; error?: string }> {
  const rawText = await res.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (res.ok) {
    return { ok: true, data: parsed as T };
  }

  const serverError =
    parsed &&
    typeof parsed === "object" &&
    "error" in parsed &&
    typeof (parsed as { error?: unknown }).error === "string"
      ? (parsed as { error: string }).error
      : null;

  const errorMessage = serverError
    ? `${serverError} (HTTP ${res.status})`
    : `${fallbackMessage} (HTTP ${res.status})`;

  return { ok: false, data: null, error: errorMessage };
}

export default function StaffMenuManager() {
  const [selectedDate, setSelectedDate] = useState<string>(todayString);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);

  // Add form state
  const [newMeal, setNewMeal] = useState<Meal>("lunch");
  const [newName, setNewName] = useState("");
  const [newQuota, setNewQuota] = useState(40);

  // Inline edits keyed by menu item id
  const [edits, setEdits] = useState<Record<string, { name: string; quota: number }>>({});

  const applyMenuData = useCallback((data: MenuItem[]) => {
    setItems(data);
    const draft: Record<string, { name: string; quota: number }> = {};
    for (const item of data) {
      draft[item.id] = { name: item.name, quota: item.quota };
    }
    setEdits(draft);
  }, []);

  const fetchMenu = useCallback(
    async (date: string) => {
      setLoading(true);
      try {
        const res = await fetch(`/api/menu?all=true&date=${encodeURIComponent(date)}`);
        const parsed = await parseApiResponse<MenuItem[]>(res, "Failed to load menu items");
        if (parsed.ok && Array.isArray(parsed.data)) {
          applyMenuData(parsed.data);
        } else if (parsed.error) {
          setFeedback({ text: parsed.error, error: true });
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : "Could not reach server";
        setFeedback({ text: `Network error loading menu: ${detail}`, error: true });
      } finally {
        setLoading(false);
      }
    },
    [applyMenuData]
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/menu?all=true&date=${encodeURIComponent(selectedDate)}`)
      .then((res) => parseApiResponse<MenuItem[]>(res, "Failed to load menu items"))
      .then((parsed) => {
        if (!active) return;
        if (parsed.ok && Array.isArray(parsed.data)) {
          applyMenuData(parsed.data);
        } else if (parsed.error) {
          setFeedback({ text: parsed.error, error: true });
        }
      })
      .catch((err) => {
        if (!active) return;
        const detail = err instanceof Error ? err.message : "Could not reach server";
        setFeedback({ text: `Network error loading menu: ${detail}`, error: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyMenuData, selectedDate]);

  async function handleAddDish(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || newQuota <= 0) {
      setFeedback({ text: "Please enter a dish name and positive portion quota.", error: true });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meal: newMeal,
          date: selectedDate,
          name: newName.trim(),
          quota: Number(newQuota),
          available: true,
        }),
      });
      const parsed = await parseApiResponse<MenuItem>(res, "Failed to add dish");
      if (!parsed.ok || !parsed.data) {
        setFeedback({ text: parsed.error || "Failed to add dish.", error: true });
      } else {
        setNewName("");
        setNewQuota(40);
        setFeedback({ text: `Added "${parsed.data.name}" for ${MEAL_LABEL[newMeal]} (${selectedDate}).` });
        await fetchMenu(selectedDate);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Could not reach server";
      setFeedback({ text: `Network error adding dish: ${detail}`, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(item: MenuItem) {
    const draft = edits[item.id];
    if (!draft) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/menu/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          quota: Number(draft.quota),
        }),
      });
      const parsed = await parseApiResponse<MenuItem>(res, "Failed to update dish");
      if (!parsed.ok || !parsed.data) {
        setFeedback({ text: parsed.error || "Failed to update dish.", error: true });
      } else {
        setFeedback({ text: `Updated "${parsed.data.name}" (quota: ${parsed.data.quota}).` });
        await fetchMenu(selectedDate);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Could not reach server";
      setFeedback({ text: `Network error updating dish: ${detail}`, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleSale(item: MenuItem) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/menu/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: !item.available }),
      });
      const parsed = await parseApiResponse<MenuItem>(res, "Failed to update availability");
      if (!parsed.ok || !parsed.data) {
        setFeedback({ text: parsed.error || "Failed to update availability.", error: true });
      } else {
        setFeedback({
          text: `"${parsed.data.name}" is now ${parsed.data.available ? "Open for Sale" : "Closed for Sale"}.`,
        });
        await fetchMenu(selectedDate);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Could not reach server";
      setFeedback({ text: `Network error updating availability: ${detail}`, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: MenuItem) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/menu/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const parsed = await parseApiResponse<{ success: boolean }>(res, "Failed to delete dish");
      if (parsed.ok) {
        setFeedback({ text: `Removed "${item.name}".` });
        await fetchMenu(selectedDate);
      } else {
        setFeedback({ text: parsed.error || "Failed to delete dish.", error: true });
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Could not reach server";
      setFeedback({ text: `Network error deleting dish: ${detail}`, error: true });
    } finally {
      setSaving(false);
    }
  }

  const inputStyle = {
    width: "100%",
    padding: "0.6rem 0.75rem",
    borderRadius: "0.625rem",
    background: "rgba(255,255,255,0.08)",
    border: "1px solid rgba(255,255,255,0.15)",
    color: "white",
    fontSize: "0.875rem",
    boxSizing: "border-box" as const,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }} className="animate-fade-up">
      {/* Date Selector + Add Dish Form */}
      <div className="glass" style={{ padding: "1.75rem" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: "1rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <UtensilsCrossed size={18} color="#818cf8" />
            <h2 style={{ fontWeight: 700, fontSize: "1.125rem", color: "white", margin: 0 }}>
              Menu Options by Date &amp; Meal
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Calendar size={14} color="rgba(255,255,255,0.55)" />
            <label htmlFor="menu-filter-date" style={{ fontSize: "0.8rem", color: "rgba(255,255,255,0.6)" }}>
              Menu Date:
            </label>
            <input
              id="menu-filter-date"
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setLoading(true);
                setSelectedDate(e.target.value);
              }}
              style={{
                padding: "0.4rem 0.65rem",
                borderRadius: "0.5rem",
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "white",
                fontSize: "0.85rem",
              }}
            />
          </div>
        </div>

        <p style={{ color: "rgba(255,255,255,0.45)", fontSize: "0.85rem", margin: "0 0 1.25rem" }}>
          Add dishes with portion quotas, edit existing options, or close items for sale.
        </p>

        <form
          onSubmit={handleAddDish}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "0.875rem",
            alignItems: "end",
          }}
        >
          <div>
            <label htmlFor="menu-meal-select" style={{ display: "block", fontSize: "0.75rem", color: "rgba(255,255,255,0.5)", marginBottom: "0.3rem" }}>
              Meal
            </label>
            <select
              id="menu-meal-select"
              value={newMeal}
              onChange={(e) => setNewMeal(e.target.value as Meal)}
              style={inputStyle}
            >
              <option value="breakfast" style={{ background: "#1e1b4b" }}>Breakfast</option>
              <option value="lunch" style={{ background: "#1e1b4b" }}>Lunch</option>
              <option value="dinner" style={{ background: "#1e1b4b" }}>Dinner</option>
            </select>
          </div>

          <div style={{ gridColumn: "span 2" }}>
            <label htmlFor="menu-name-input" style={{ display: "block", fontSize: "0.75rem", color: "rgba(255,255,255,0.5)", marginBottom: "0.3rem" }}>
              Dish Name
            </label>
            <input
              id="menu-name-input"
              type="text"
              placeholder="e.g. Grilled Chicken & Rice"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
              style={inputStyle}
            />
          </div>

          <div>
            <label htmlFor="menu-quota-input" style={{ display: "block", fontSize: "0.75rem", color: "rgba(255,255,255,0.5)", marginBottom: "0.3rem" }}>
              Portion Quota
            </label>
            <input
              id="menu-quota-input"
              type="number"
              min="1"
              max="1000"
              value={newQuota}
              onChange={(e) => setNewQuota(Number(e.target.value))}
              required
              style={inputStyle}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="btn-primary"
            id="add-menu-submit-btn"
            style={{ padding: "0.6rem 1rem", fontSize: "0.875rem", height: "fit-content" }}
          >
            <Plus size={15} />
            Add Dish
          </button>
        </form>

        {feedback && (
          <p
            role="status"
            style={{
              color: feedback.error ? "#fda4af" : "#6ee7b7",
              fontSize: "0.8125rem",
              marginTop: "0.875rem",
              marginBottom: 0,
            }}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* Existing Menu Items for Selected Date */}
      <div className="glass" style={{ padding: "1.75rem" }}>
        <h2 style={{ fontWeight: 700, fontSize: "1.125rem", color: "white", margin: "0 0 1rem" }}>
          Menu Items for {selectedDate}
        </h2>

        {loading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: "2rem" }}>
            <Loader2 size={28} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            {(["breakfast", "lunch", "dinner"] as Meal[]).map((mealKey) => {
              const mealItems = items.filter((m) => m.meal === mealKey);
              return (
                <div key={mealKey}>
                  <h3 style={{ fontSize: "0.9375rem", fontWeight: 700, color: "rgba(255,255,255,0.85)", marginBottom: "0.5rem" }}>
                    {MEAL_LABEL[mealKey]} ({mealItems.length} dish{mealItems.length === 1 ? "" : "es"})
                  </h3>

                  {mealItems.length === 0 ? (
                    <p style={{ color: "rgba(255,255,255,0.35)", fontSize: "0.8rem", margin: "0.25rem 0" }}>
                      No dishes configured for {MEAL_LABEL[mealKey]} on {selectedDate}.
                    </p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
                      {mealItems.map((item) => {
                        const draft = edits[item.id] ?? { name: item.name, quota: item.quota };
                        const isSoldOut = item.reserved >= item.quota;
                        const remaining = Math.max(item.quota - item.reserved, 0);

                        return (
                          <div
                            key={item.id}
                            data-testid={`staff-menu-item-${item.id}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              padding: "0.875rem 1rem",
                              borderRadius: "0.75rem",
                              background: !item.available
                                ? "rgba(244,63,94,0.06)"
                                : "rgba(255,255,255,0.04)",
                              border: !item.available
                                ? "1px solid rgba(244,63,94,0.25)"
                                : "1px solid rgba(255,255,255,0.08)",
                              flexWrap: "wrap",
                              gap: "0.75rem",
                            }}
                          >
                            <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                                <input
                                  id={`menu-edit-name-${item.id}`}
                                  type="text"
                                  aria-label={`Dish name for ${item.name}`}
                                  value={draft.name}
                                  onChange={(e) =>
                                    setEdits((prev) => ({
                                      ...prev,
                                      [item.id]: { ...draft, name: e.target.value },
                                    }))
                                  }
                                  style={{
                                    flex: "1 1 180px",
                                    padding: "0.35rem 0.6rem",
                                    borderRadius: "0.45rem",
                                    background: "rgba(255,255,255,0.07)",
                                    border: "1px solid rgba(255,255,255,0.14)",
                                    color: "white",
                                    fontSize: "0.875rem",
                                    fontWeight: 600,
                                  }}
                                />
                                <span
                                  className={
                                    !item.available || isSoldOut
                                      ? "badge badge-full"
                                      : "badge badge-active"
                                  }
                                >
                                  {!item.available
                                    ? "Closed for Sale"
                                    : isSoldOut
                                    ? "Sold Out"
                                    : "On Sale"}
                                </span>
                              </div>
                              <p style={{ color: "rgba(255,255,255,0.45)", fontSize: "0.78rem", margin: 0 }}>
                                {item.reserved} / {item.quota} reserved &nbsp;·&nbsp; {remaining} remaining &nbsp;·&nbsp; ID: {item.id}
                              </p>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                                <label
                                  htmlFor={`menu-edit-quota-${item.id}`}
                                  style={{ fontSize: "0.75rem", color: "rgba(255,255,255,0.5)" }}
                                >
                                  Quota:
                                </label>
                                <input
                                  id={`menu-edit-quota-${item.id}`}
                                  type="number"
                                  min={Math.max(item.reserved, 1)}
                                  max="1000"
                                  value={draft.quota}
                                  onChange={(e) =>
                                    setEdits((prev) => ({
                                      ...prev,
                                      [item.id]: { ...draft, quota: Number(e.target.value) },
                                    }))
                                  }
                                  style={{
                                    width: 64,
                                    padding: "0.3rem 0.4rem",
                                    borderRadius: "0.375rem",
                                    background: "rgba(255,255,255,0.08)",
                                    border: "1px solid rgba(255,255,255,0.15)",
                                    color: "white",
                                    fontSize: "0.8125rem",
                                    textAlign: "center",
                                  }}
                                />
                              </div>

                              <button
                                type="button"
                                id={`menu-save-${item.id}`}
                                onClick={() => void handleSaveEdit(item)}
                                disabled={saving}
                                title="Save dish edits"
                                style={{
                                  padding: "0.35rem 0.65rem",
                                  borderRadius: "0.5rem",
                                  background: "rgba(99,102,241,0.2)",
                                  border: "1px solid rgba(99,102,241,0.4)",
                                  color: "#c7d2fe",
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "0.3rem",
                                }}
                              >
                                <Save size={12} />
                                Save
                              </button>

                              <button
                                type="button"
                                id={`menu-toggle-sale-${item.id}`}
                                onClick={() => void handleToggleSale(item)}
                                disabled={saving}
                                style={{
                                  padding: "0.35rem 0.65rem",
                                  borderRadius: "0.5rem",
                                  background: item.available
                                    ? "rgba(244,63,94,0.15)"
                                    : "rgba(16,185,129,0.18)",
                                  border: item.available
                                    ? "1px solid rgba(244,63,94,0.3)"
                                    : "1px solid rgba(16,185,129,0.3)",
                                  color: item.available ? "#fda4af" : "#6ee7b7",
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "0.3rem",
                                }}
                              >
                                <Power size={12} />
                                {item.available ? "Close Sale" : "Reopen Sale"}
                              </button>

                              <button
                                type="button"
                                id={`menu-delete-${item.id}`}
                                onClick={() => void handleDelete(item)}
                                disabled={saving}
                                title="Delete dish"
                                style={{
                                  padding: "0.35rem 0.5rem",
                                  borderRadius: "0.5rem",
                                  background: "rgba(255,255,255,0.06)",
                                  border: "1px solid rgba(255,255,255,0.12)",
                                  color: "rgba(255,255,255,0.5)",
                                  cursor: "pointer",
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
