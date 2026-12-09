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
      const res = await fetch("/api/auth/student");
      const data = await res.json();
      setStudent(data.authenticated ? data.student : null);
    } catch {
      setStudent(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/student")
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
    await fetch("/api/auth/student", { method: "DELETE" });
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

  const navLinks = [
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
    {
      id: "nav-staff-link",
      href: "/staff",
      matchPath: "/staff",
      label: "Staff Panel",
      icon: ShieldCheck,
      ariaLabel: "Open staff panel",
    },
  ];

  return (
    <header
      style={{
        background: "rgba(255,255,255,0.04)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        borderBottom: "1px solid rgba(255,255,255,0.1)",
        position: "sticky",
        top: 0,
        zIndex: 50,
      }}
      role="banner"
    >
      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          padding: "0 1.25rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: "4rem",
          gap: "0.75rem",
        }}
      >
        {/* Logo */}
        <Link
          href="/"
          aria-label="DormDine – go to home"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
            textDecoration: "none",
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "0.75rem",
              background: "linear-gradient(135deg, #6366f1, #4f46e5)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 4px 12px rgba(99,102,241,0.45)",
              flexShrink: 0,
            }}
          >
            <UtensilsCrossed size={18} color="white" />
          </div>
          <span
            style={{
              fontWeight: 800,
              fontSize: "1.125rem",
              color: "white",
              letterSpacing: "-0.02em",
              whiteSpace: "nowrap",
            }}
          >
            DormDine
          </span>
        </Link>

        {/* Navigation */}
        <nav
          aria-label="Main navigation"
          style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}
        >
          {navLinks.map(({ id, href, matchPath, label, icon: Icon, ariaLabel }) => {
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
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.45rem 0.8rem",
                  borderRadius: "0.625rem",
                  fontSize: "0.875rem",
                  fontWeight: active ? 600 : 500,
                  textDecoration: "none",
                  color: active ? "white" : "rgba(255,255,255,0.6)",
                  background: active ? "rgba(99,102,241,0.25)" : "transparent",
                  border: active
                    ? "1px solid rgba(99,102,241,0.4)"
                    : "1px solid transparent",
                  transition: "all 0.2s ease",
                  whiteSpace: "nowrap",
                }}
              >
                <Icon size={15} />
                <span style={{ display: "none" }} className="sm:inline-block">
                  {label}
                </span>
              </Link>
            );
          })}

          {student ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.35rem",
                marginLeft: "0.35rem",
              }}
            >
              <span
                data-testid="navbar-student-badge"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.35rem 0.65rem",
                  borderRadius: "9999px",
                  background: "rgba(16,185,129,0.14)",
                  border: "1px solid rgba(16,185,129,0.3)",
                  color: "#6ee7b7",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                <UserCheck size={13} />
                <span>{student.studentId}</span>
              </span>
              <button
                type="button"
                id="student-logout-btn"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  padding: "0.4rem 0.65rem",
                  borderRadius: "0.625rem",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "rgba(255,255,255,0.7)",
                  fontSize: "0.8rem",
                  fontWeight: 500,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                <LogOut size={14} />
                <span style={{ display: "none" }} className="sm:inline-block">
                  Sign Out
                </span>
              </button>
            </div>
          ) : (
            <Link
              id="nav-login-link"
              href="/login"
              aria-label="Student sign in"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                padding: "0.45rem 0.85rem",
                marginLeft: "0.35rem",
                borderRadius: "0.625rem",
                fontSize: "0.875rem",
                fontWeight: 600,
                textDecoration: "none",
                color: "#c7d2fe",
                background: "rgba(99,102,241,0.18)",
                border: "1px solid rgba(99,102,241,0.35)",
                whiteSpace: "nowrap",
              }}
            >
              <LogIn size={14} />
              <span>Sign In</span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
