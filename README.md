# 🍽️ DormDine – Cafeteria Reservation System

> Skip the queue. Reserve your seat and dish. Walk in with a QR code.

DormDine is a full-stack web application that allows university dormitory students to sign in, pre-book cafeteria time slots and daily meal options, receive a unique QR code, and check in seamlessly. Cafeteria staff manage daily menus, monitor slot occupancy in real time, and validate student entries via camera QR scanning or manual reservation codes.

---

## ✨ Features

### Student Flow (`/login`, `/`, `/reserve`, `/my-reservations`)
- **Pre-registered Student Login (`/login`):** HMAC-signed `HttpOnly` student session cookies with server-side ownership enforcement (self-registration disabled).
- **Meal, Time Slot & Dish Selection:** Pick Breakfast, Lunch, or Dinner → choose an upcoming `Europe/Istanbul` time slot (ended slots are disabled and shown as `Ended`) → pick one available dish (sold-out dishes are visible but disabled) → review Date, Time Slot, and Dish summary → confirm.
- **Minimal QR Code & History (`/my-reservations`):** Generates a scannable QR code containing only the reservation ID (`{"id":"RES..."}`), tracks active/checked-in/expired/cancelled records, removes QR actions on cancelled or expired records, and releases both slot capacity and dish portion quota atomically on valid cancellation.
- **Mobile-first Responsive UI:** Single-column mobile layout (`320px–430px+`), `≥44×44px` touch targets, compact mobile student identity bar, and full-width QR display below cards on phones (two-column layout on desktop).

### Staff Panel (`/staff`)
- **Signed Staff Session:** PIN login issues an HMAC-signed `HttpOnly` session token; student sessions alone cannot manage menus, slots, reports, or check-ins (`403`).
- **Real-Time Slot Overview & Analytics:** Live slot occupancy counter (`Slot Occupancy (Booked)`) separated clearly from today's `Europe/Istanbul` live reservation counts (`Active Today`, `Checked In Today`).
- **Menu Management:** Add, edit, close/reopen for sale, or delete dishes per date and meal with portion quotas.
- **Slot Management:** Create, resize, enable/disable, or delete dining time slots.
- **QR & Manual Code Check-in:** Camera QR scanning (`html5-qrcode`) plus manual reservation ID fallback (6-character suffix or full ID), displaying the student's selected dish and enforcing `Europe/Istanbul` time boundaries.
- **CSV Reports:** Staff-protected daily attendance and slot utilization CSV exports.

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS v4 |
| Icons | Lucide React |
| QR Generation | `qrcode.react` |
| QR Scanning | `html5-qrcode` |
| Primary Storage | PostgreSQL (`pg`) with row-level locks (`FOR UPDATE`) & atomic transactions |
| Fallback Storage | Local JSON file store (`.data/dormdine.json`) |
| Testing | Node.js built-in test runner (`node --test`) + Playwright Chromium E2E |

---

## 🗄️ PostgreSQL vs Local JSON Fallback

DormDine supports two persistent storage modes selected via `DORMDINE_STORAGE` (and `DATABASE_URL`):

| Mode | Configuration | Behavior & Use Case |
|------|---------------|---------------------|
| **PostgreSQL (Recommended)** | `DORMDINE_STORAGE=postgres` and `DATABASE_URL=postgresql://...` | Uses PostgreSQL tables (`time_slots`, `menu_items`, `reservations`), transactional advisory + row locks (`pg_advisory_xact_lock`, `SELECT ... FOR UPDATE`), and a partial unique index to guarantee atomic slot + dish quota updates under high concurrency (verified with 25 concurrent requests). Automatically initializes/migrates schema on first run. |
| **Local JSON Fallback** | `DORMDINE_STORAGE=file` (or omit `DATABASE_URL`) | Persists data to `.data/dormdine.json` (customizable via `DORMDINE_DATA_FILE`) using in-process lock serialization. Intended for quick single-process local demos without running a PostgreSQL server. Not recommended for multi-instance production deployments. |

---

## 🔐 Environment Variables & Local Demo Setup

Copy `.env.example` to `.env.local` (never commit `.env.local` or real credentials):

```bash
cp .env.example .env.local
```

### Variable Reference

| Variable Name | Required? | Description |
|---------------|-----------|-------------|
| `DORMDINE_STORAGE` | Optional | `"postgres"` (recommended), `"file"` (JSON fallback), or `"memory"` (ephemeral tests). |
| `DATABASE_URL` | Required for PostgreSQL | PostgreSQL connection string (e.g. `postgresql://localhost:5432/dormdine`). |
| `DORMDINE_DATA_FILE` | Optional | Custom JSON file path when `DORMDINE_STORAGE=file` (default: `.data/dormdine.json`). |
| `STAFF_PIN` | **Required in production** | PIN to unlock `/staff`. In local development (`NODE_ENV=development`), falls back to `1234` if unset. In `NODE_ENV=production`, default `1234` or missing `STAFF_PIN` is blocked (`503`). |
| `SESSION_SECRET` | **Required in production** | Secret string (minimum 16 characters) used to HMAC-sign both Student and Staff `HttpOnly` session cookies. In `NODE_ENV=production`, missing, short, or default dev secrets are blocked (`503`). |
| `DORMDINE_STUDENT_ACCOUNTS_JSON` | Optional | JSON array of pre-defined student accounts (`[{"studentId":"...","studentName":"...","password":"..."}]`). Overrides/extends built-in development demo accounts. |
| `NEXT_PUBLIC_APP_URL` | Optional | Base application URL (default: `http://localhost:3000`). |

> **Security Note:** Never commit `.env.local`, real student credentials, production `STAFF_PIN`, or `SESSION_SECRET` values to Git.

---

## 🚀 Getting Started

### Prerequisites
- Node.js 22 (matches CI)
- npm 10+
- PostgreSQL 16+ (optional if running with `DORMDINE_STORAGE=file`, required for PostgreSQL mode and E2E tests)

### Local Development

```bash
# Install dependencies
npm install

# Run in local development mode (uses .env.local)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser:
- **Student Login:** `http://localhost:3000/login`
- **Staff Panel:** `http://localhost:3000/staff`

### Production Build & Run

When running `npm start` (`NODE_ENV=production`), set a non-default `STAFF_PIN` and a strong `SESSION_SECRET` (≥16 characters) in your environment or `.env.local`:

```bash
npm run build
STAFF_PIN="<your-non-default-pin>" SESSION_SECRET="<strong-random-secret-min-16-chars>" npm start
```

---

## 🧪 Running Tests

```bash
# Lint and TypeScript typecheck
npm run lint
npx tsc --noEmit

# Unit, API (JSON fallback), Auth, Time Boundary & PostgreSQL integration tests
DATABASE_URL="postgresql://localhost:5432/dormdine_test" DORMDINE_STORAGE=postgres npm test

# Build & run Playwright Chromium E2E tests (Desktop + 320/390/430px Mobile)
npm run build
DATABASE_URL="postgresql://localhost:5432/dormdine_test" DORMDINE_STORAGE=postgres npm run test:e2e
```

---

## 🔌 API Reference

| Method | Endpoint | Auth Required | Description |
|--------|----------|---------------|-------------|
| `GET` / `POST` / `DELETE` | `/api/auth/student` | Public / Student | Check, sign in, or sign out student session |
| `GET` / `POST` / `DELETE` | `/api/auth/staff` | Public / Staff | Check, unlock (PIN), or lock staff session |
| `GET` | `/api/slots?meal=lunch` | Public | List time slots (`all=true` includes disabled) |
| `POST` | `/api/slots` | **Staff** | Create a new time slot |
| `PATCH` / `DELETE` | `/api/slots/:id` | **Staff** | Update capacity/status or delete a slot |
| `GET` | `/api/menu?meal=lunch&date=YYYY-MM-DD` | Public | List available dishes (`all=true` includes closed) |
| `POST` / `PATCH` / `DELETE` | `/api/menu` & `/api/menu/:id` | **Staff** | Add, edit, close/reopen, or delete menu dishes |
| `GET` | `/api/reservations` | Student (own) / Staff (all) | List reservations (`?mine=true` requires student) |
| `POST` | `/api/reservations` | **Student** | Atomically book slot + single dish (1 active/meal/day) |
| `GET` | `/api/reservations/:id` | Owner / Staff | Fetch reservation details for QR or check-in |
| `PATCH` | `/api/reservations/:id` | **Staff** (check-in) / Owner (cancel) | Check in student or cancel active reservation |
| `DELETE` | `/api/reservations/:id` | **Student (Owner)** | Cancel active reservation and release slot + dish quota |
| `GET` | `/api/reports/export?type=attendance\|slots` | **Staff** | Export CSV attendance or slot utilization report |

---

## 👥 Team

SE3003 – Software Project Management  
Group project – Cafeteria Reservation System
