"use client";
import { useCallback, useEffect, useState } from "react";
import type { Meal, MenuItem } from "@/lib/types";
import { getIstanbulToday } from "@/lib/time";
import { parseApiResponse } from "@/lib/clientUtils";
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

interface StaffMenuManagerProps {
  defaultDate?: string;
}

export default function StaffMenuManager({ defaultDate }: StaffMenuManagerProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() => defaultDate || getIstanbulToday());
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
        const res = await fetch(`/api/menu?all=true&date=${encodeURIComponent(date)}`, {
          cache: "no-store",
        });
        const parsed = await parseApiResponse<MenuItem[]>(res, "Failed to load menu items");
        if (parsed.ok && Array.isArray(parsed.data)) {
          applyMenuData(parsed.data);
        } else if (parsed.error) {
          setFeedback({ text: parsed.error, error: true });
        }
      } catch {
        setFeedback({
          text: "Unable to connect to the server while loading menu items.",
          error: true,
        });
      } finally {
        setLoading(false);
      }
    },
    [applyMenuData]
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/menu?all=true&date=${encodeURIComponent(selectedDate)}`, {
      cache: "no-store",
    })
      .then((res) => parseApiResponse<MenuItem[]>(res, "Failed to load menu items"))
      .then((parsed) => {
        if (!active) return;
        if (parsed.ok && Array.isArray(parsed.data)) {
          applyMenuData(parsed.data);
        } else if (parsed.error) {
          setFeedback({ text: parsed.error, error: true });
        }
      })
      .catch(() => {
        if (!active) return;
        setFeedback({
          text: "Unable to connect to the server while loading menu items.",
          error: true,
        });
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
    } catch {
      setFeedback({
        text: "Unable to connect to the server while adding dish.",
        error: true,
      });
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
    } catch {
      setFeedback({
        text: "Unable to connect to the server while updating dish.",
        error: true,
      });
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
    } catch {
      setFeedback({
        text: "Unable to connect to the server while updating availability.",
        error: true,
      });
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
    } catch {
      setFeedback({
        text: "Unable to connect to the server while deleting dish.",
        error: true,
      });
    } finally {
      setSaving(false);
    }
  }

  const inputStyle = {
    width: "100%",
    padding: "0.65rem 0.75rem",
    borderRadius: "0.625rem",
    background: "rgba(255,255,255,0.08)",
    border: "1px solid rgba(255,255,255,0.2)",
    color: "white",
    fontSize: "0.875rem",
    boxSizing: "border-box" as const,
    minHeight: 44,
  };

  return (
    <div className="flex flex-col gap-6 animate-fade-up">
      {/* Date Selector + Add Dish Form */}
      <div className="glass p-4 sm:p-7">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <div className="flex items-center gap-2">
            <UtensilsCrossed size={18} color="#a5b4fc" aria-hidden="true" />
            <h2 className="font-bold text-lg text-white m-0">
              Menu Options by Date &amp; Meal
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Calendar size={14} color="rgba(226,232,240,0.8)" aria-hidden="true" />
            <label htmlFor="menu-filter-date" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
              className="px-3 py-2 rounded-lg text-white text-sm min-h-[44px]"
              style={{
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.2)",
              }}
            />
          </div>
        </div>

        <p className="text-sm mt-0 mb-5" style={{ color: "var(--text-secondary)" }}>
          Add dishes with portion quotas, edit existing options, or close items for sale.
        </p>

        {/* Fully responsive form grid: 1 col on phone, 2 cols on sm, 5-track on lg */}
        <form
          onSubmit={handleAddDish}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-end"
        >
          <div>
            <label htmlFor="menu-meal-select" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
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

          <div className="sm:col-span-2">
            <label htmlFor="menu-name-input" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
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
            <label htmlFor="menu-quota-input" className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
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
            className="btn-primary touch-target w-full justify-center px-4 py-2.5 text-sm"
            id="add-menu-submit-btn"
          >
            <Plus size={15} aria-hidden="true" />
            Add Dish
          </button>
        </form>

        {feedback && (
          <div
            role="status"
            className={`mt-4 ${feedback.error ? "alert-error" : "alert-success"}`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Existing Menu Items for Selected Date */}
      <div className="glass p-4 sm:p-7">
        <h2 className="font-bold text-lg text-white mt-0 mb-4">
          Menu Items for {selectedDate}
        </h2>

        {loading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: "2rem" }}>
            <Loader2 size={28} color="#818cf8" style={{ animation: "spin 1s linear infinite" }} />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {(["breakfast", "lunch", "dinner"] as Meal[]).map((mealKey) => {
              const mealItems = items.filter((m) => m.meal === mealKey);
              return (
                <div key={mealKey}>
                  <h3 className="text-sm font-bold text-slate-100 mt-0 mb-2">
                    {MEAL_LABEL[mealKey]} ({mealItems.length} dish{mealItems.length === 1 ? "" : "es"})
                  </h3>

                  {mealItems.length === 0 ? (
                    <p className="text-xs my-1" style={{ color: "var(--text-muted)" }}>
                      No dishes configured for {MEAL_LABEL[mealKey]} on {selectedDate}.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {mealItems.map((item) => {
                        const draft = edits[item.id] ?? { name: item.name, quota: item.quota };
                        const isSoldOut = item.reserved >= item.quota;
                        const remaining = Math.max(item.quota - item.reserved, 0);

                        return (
                          <div
                            key={item.id}
                            data-testid={`staff-menu-item-${item.id}`}
                            className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl"
                            style={{
                              background: !item.available
                                ? "rgba(244,63,94,0.08)"
                                : "rgba(255,255,255,0.05)",
                              border: !item.available
                                ? "1px solid rgba(251,113,133,0.35)"
                                : "1px solid rgba(255,255,255,0.1)",
                            }}
                          >
                            <div className="flex-1 min-w-0 flex flex-col gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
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
                                  className="flex-1 min-w-[160px] px-3 py-2 rounded-lg text-white text-sm font-semibold min-h-[44px]"
                                  style={{
                                    background: "rgba(255,255,255,0.08)",
                                    border: "1px solid rgba(255,255,255,0.2)",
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
                              <p className="text-xs m-0" style={{ color: "var(--text-secondary)" }}>
                                {item.reserved} / {item.quota} reserved &nbsp;·&nbsp; {remaining} remaining &nbsp;·&nbsp; ID: {item.id}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5">
                                <label
                                  htmlFor={`menu-edit-quota-${item.id}`}
                                  className="text-xs"
                                  style={{ color: "var(--text-secondary)" }}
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
                                  className="w-20 px-2 py-2 rounded-lg text-white text-sm text-center min-h-[44px]"
                                  style={{
                                    background: "rgba(255,255,255,0.08)",
                                    border: "1px solid rgba(255,255,255,0.2)",
                                  }}
                                />
                              </div>

                              <button
                                type="button"
                                id={`menu-save-${item.id}`}
                                onClick={() => void handleSaveEdit(item)}
                                disabled={saving}
                                title="Save dish edits"
                                className="touch-target px-3 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                                style={{
                                  background: "rgba(99,102,241,0.28)",
                                  border: "1px solid rgba(129,140,248,0.5)",
                                  color: "#e0e7ff",
                                }}
                              >
                                <Save size={13} aria-hidden="true" />
                                Save
                              </button>

                              <button
                                type="button"
                                id={`menu-toggle-sale-${item.id}`}
                                onClick={() => void handleToggleSale(item)}
                                disabled={saving}
                                className="touch-target px-3 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                                style={{
                                  background: item.available
                                    ? "rgba(225,29,72,0.2)"
                                    : "rgba(16,185,129,0.22)",
                                  border: item.available
                                    ? "1px solid rgba(251,113,133,0.45)"
                                    : "1px solid rgba(52,211,153,0.45)",
                                  color: item.available ? "#ffe4e6" : "#a7f3d0",
                                }}
                              >
                                <Power size={13} aria-hidden="true" />
                                {item.available ? "Close Sale" : "Reopen Sale"}
                              </button>

                              <button
                                type="button"
                                id={`menu-delete-${item.id}`}
                                onClick={() => void handleDelete(item)}
                                disabled={saving}
                                title="Delete dish"
                                aria-label="Delete dish"
                                className="touch-target inline-flex items-center justify-center rounded-xl cursor-pointer"
                                style={{
                                  background: "rgba(255,255,255,0.08)",
                                  border: "1px solid rgba(255,255,255,0.18)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                <Trash2 size={14} aria-hidden="true" />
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
