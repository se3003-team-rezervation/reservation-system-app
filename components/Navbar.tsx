"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  UtensilsCrossed,
  CalendarCheck,
  ShieldCheck,
  LogIn,
  LogOut,
  UserCheck,
} from "lucide-react";
import { clearStudentLocalData } from "@/lib/clientUtils";

interface StudentIdentity {
  studentId: string;
  studentName: string;
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [student, setStudent] = useState<StudentIdentity | null>(null);

  const fetchStudentSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/student", { cache: "no-store" });
      const data = await res.json();
      setStudent(data.authenticated ? data.student : null);
    } catch {
      setStudent(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/student", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (active) {
          setStudent(data.authenticated ? data.student : null);
        }
      })
      .catch(() => {
        if (active) setStudent(null);
      });

    const handleAuthChange = () => {
      void fetchStudentSession();
    };
    window.addEventListener("dormDineStudentAuthChange", handleAuthChange);
    return () => {
      active = false;
      window.removeEventListener("dormDineStudentAuthChange", handleAuthChange);
    };
  }, [fetchStudentSession, pathname]);

  async function handleLogout() {
    try {
      await fetch("/api/auth/student", { method: "DELETE" });
    } catch {
      // Proceed with local cleanup even if offline
    }
    clearStudentLocalData();
    setStudent(null);
    window.dispatchEvent(new Event("dormDineStudentAuthChange"));
    if (pathname === "/reserve" || pathname === "/my-reservations") {
      router.push("/login");
    }
  }

  const reserveHref = student ? "/" : "/login?next=%2F";
  const myReservationsHref = student
    ? "/my-reservations"
    : "/login?next=%2Fmy-reservations";

  const studentLinks = [
    {
      id: "nav-reserve-link",
      href: reserveHref,
      matchPath: "/",
      label: "Reserve",
      icon: UtensilsCrossed,
      ariaLabel: "Make a reservation",
    },
    {
      id: "nav-my-reservations-link",
      href: myReservationsHref,
      matchPath: "/my-reservations",
      label: "My Reservations",
      icon: CalendarCheck,
      ariaLabel: "View my reservations",
    },
  ];

  const isStaffActive = pathname === "/staff";

  return (
    <header
      style={{
        background: "rgba(15, 12, 41, 0.78)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        borderBottom: "1px solid rgba(255,255,255,0.12)",
        position: "sticky",
        top: 0,
        zIndex: 50,
      }}
      role="banner"
    >
      <div className="max-w-[1100px] mx-auto px-3 sm:px-5 py-2 flex items-center justify-between gap-2 min-h-[60px]">
        {/* Brand */}
        <Link
          href="/"
          aria-label="DormDine – go to home"
          className="flex items-center gap-2 no-underline shrink-0 min-h-[44px]"
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: "0.75rem",
              background: "linear-gradient(135deg, #6366f1, #4f46e5)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 4px 12px rgba(99,102,241,0.45)",
              flexShrink: 0,
            }}
          >
            <UtensilsCrossed size={17} color="white" />
          </div>
          <span
            className="hidden min-[360px]:inline font-extrabold text-base sm:text-lg text-white tracking-tight whitespace-nowrap"
          >
            DormDine
          </span>
        </Link>

        {/* Navigation: Student section clearly separated from Staff section */}
        <nav
          aria-label="Main navigation"
          className="flex items-center gap-1 sm:gap-2 min-w-0"
        >
          {/* Student Navigation Group */}
          <div
            role="group"
            aria-label="Student navigation"
            className="flex items-center gap-1"
          >
            {studentLinks.map(({ id, href, matchPath, label, icon: Icon, ariaLabel }) => {
              const active =
                pathname === matchPath ||
                (matchPath === "/" && pathname === "/reserve");
              return (
                <Link
                  key={id}
                  id={id}
                  href={href}
                  aria-label={ariaLabel}
                  aria-current={active ? "page" : undefined}
                  title={label}
                  className="touch-target inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl text-sm whitespace-nowrap transition-all no-underline"
                  style={{
                    fontWeight: active ? 700 : 500,
                    color: active ? "#ffffff" : "rgba(226,232,240,0.85)",
                    background: active ? "rgba(99,102,241,0.3)" : "rgba(255,255,255,0.04)",
                    border: active
                      ? "1px solid rgba(129,140,248,0.6)"
                      : "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="hidden md:inline">{label}</span>
                </Link>
              );
            })}
          </div>

          {/* Visual Separator between Student and Staff sections */}
          <span
            aria-hidden="true"
            className="h-6 w-px bg-white/20 mx-0.5 sm:mx-1 shrink-0"
          />

          {/* Staff Navigation Link (distinct visual styling) */}
          <Link
            id="nav-staff-link"
            href="/staff"
            aria-label="Open staff panel"
            aria-current={isStaffActive ? "page" : undefined}
            title="Staff Panel"
            className="touch-target inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl text-sm whitespace-nowrap transition-all no-underline"
            style={{
              fontWeight: isStaffActive ? 700 : 600,
              color: isStaffActive ? "#fef3c7" : "#fde68a",
              background: isStaffActive
                ? "rgba(245,158,11,0.28)"
                : "rgba(245,158,11,0.12)",
              border: isStaffActive
                ? "1px solid rgba(251,191,36,0.65)"
                : "1px solid rgba(251,191,36,0.32)",
            }}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            <span className="hidden md:inline">Staff Panel</span>
          </Link>

          {/* Desktop Student Account Area / Sign In */}
          {student ? (
            <div className="hidden sm:flex items-center gap-1.5 ml-1">
              <div
                data-testid="navbar-student-badge"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold max-w-[230px]"
                style={{
                  background: "rgba(16,185,129,0.18)",
                  border: "1px solid rgba(52,211,153,0.4)",
                  color: "#a7f3d0",
                }}
              >
                <UserCheck size={14} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{student.studentName}</span>
                <span className="opacity-75 font-mono shrink-0">· {student.studentId}</span>
              </div>
              <button
                type="button"
                id="student-logout-btn"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="touch-target inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  background: "rgba(255,255,255,0.08)",
                  border: "1px solid rgba(255,255,255,0.18)",
                  color: "#f1f5f9",
                }}
              >
                <LogOut size={15} aria-hidden="true" />
                <span className="hidden lg:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <Link
              id="nav-login-link"
              href="/login"
              aria-label="Student sign in"
              className="touch-target inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-sm font-semibold no-underline whitespace-nowrap"
              style={{
                color: "#e0e7ff",
                background: "rgba(99,102,241,0.28)",
                border: "1px solid rgba(129,140,248,0.5)",
              }}
            >
              <LogIn size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Sign In</span>
            </Link>
          )}
        </nav>
      </div>

      {/* Compact Mobile Student Account Bar (<640px): shows student name + ID + 44x44 Sign Out with zero overflow */}
      {student && (
        <div
          data-testid="mobile-student-account-bar"
          className="sm:hidden border-t border-white/10 px-3 py-1.5 flex items-center justify-between gap-2"
          style={{ background: "rgba(16,185,129,0.08)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <UserCheck size={15} color="#6ee7b7" className="shrink-0" aria-hidden="true" />
            <div className="min-w-0 leading-tight">
              <p className="text-xs font-semibold text-white truncate m-0">
                {student.studentName}
              </p>
              <p className="text-[11px] font-mono text-emerald-200 m-0">
                {student.studentId}
              </p>
            </div>
          </div>
          <button
            type="button"
            id="mobile-student-logout-btn"
            onClick={handleLogout}
            aria-label="Sign out"
            className="touch-target inline-flex items-center justify-center gap-1 px-3 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
            style={{
              background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.2)",
              color: "#f8fafc",
            }}
          >
            <LogOut size={14} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      )}
    </header>
  );
}
