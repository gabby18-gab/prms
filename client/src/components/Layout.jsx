import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings as SettingsIcon,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { cx } from '../lib/format.js';
import { Badge } from './ui.jsx';

const NAV_SECTIONS = [
  {
    label: 'Operations',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/devices', label: 'Devices', icon: Smartphone },
      { to: '/groups', label: 'Device Groups', icon: Users },
      { to: '/policies', label: 'App Restrictions', icon: ShieldAlert },
      { to: '/rentals', label: 'Rental Management', icon: ClipboardList },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/activity', label: 'Activity Logs', icon: ScrollText },
      { to: '/settings', label: 'Settings', icon: SettingsIcon },
    ],
  },
];

function pageTitle(pathname) {
  if (pathname === '/') return 'Dashboard';
  if (pathname.startsWith('/devices/')) return 'Device details';
  if (pathname.startsWith('/devices')) return 'Devices';
  if (pathname.startsWith('/groups')) return 'Device Groups';
  if (pathname === '/policies/new') return 'New policy';
  if (/^\/policies\/[^/]+\/edit$/.test(pathname)) return 'Edit policy';
  if (pathname.startsWith('/policies')) return 'App Restrictions';
  if (pathname.startsWith('/rentals')) return 'Rental Management';
  if (pathname.startsWith('/activity')) return 'Activity Logs';
  if (pathname.startsWith('/settings')) return 'Settings';
  return 'PRMS';
}

function initials(name) {
  return String(name || 'A')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function SidebarContent({ onNavigate }) {
  const { admin, provider, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-3 px-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-lg shadow-brand-950/40">
          <Smartphone className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="leading-tight">
          <p className="text-[15px] font-bold tracking-wide text-white">PRMS</p>
          <p className="text-[11px] font-medium text-slate-400">Phone Rental Suite</p>
        </div>
      </div>

      <nav className="prms-sidebar-scroll mt-2 flex-1 space-y-6 overflow-y-auto px-3 pb-4" aria-label="Main navigation">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {section.label}
            </p>
            <ul className="space-y-1">
              {section.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cx(
                        'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition',
                        isActive
                          ? 'bg-white/10 text-white shadow-sm ring-1 ring-inset ring-white/10'
                          : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand-400"
                            aria-hidden="true"
                          />
                        )}
                        <item.icon
                          className={cx('h-[18px] w-[18px] shrink-0', isActive ? 'text-brand-300' : 'text-slate-500 group-hover:text-slate-300')}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}

        <div className="mx-1 rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Device provider</p>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            {provider.isDemo ? (
              <>
                <span className="font-semibold text-violet-300">DEMO mode.</span> New phones are simulation-only; no
                real device is controlled.
              </>
            ) : provider.androidConfigured ? (
              <>
                <span className="font-semibold text-indigo-300">Android Enterprise.</span> New phones are managed with
                the Android Management API.
              </>
            ) : (
              <>
                <span className="font-semibold text-red-300">Android Enterprise</span> is active but not verified.
                Finish setup in Settings.
              </>
            )}
          </p>
        </div>
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-slate-100 ring-1 ring-white/10">
            {initials(admin?.name)}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium text-slate-100">{admin?.name || 'Administrator'}</p>
            <p className="truncate text-[11px] text-slate-400">{admin?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Layout() {
  const location = useLocation();
  const { admin, provider } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const title = useMemo(() => pageTitle(location.pathname), [location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  const providerPill = provider.isDemo ? (
    <Badge tone="violet" title="Demo provider: simulation only, no real device control">
      DEMO mode
    </Badge>
  ) : provider.androidConfigured ? (
    <Badge tone="indigo" title={provider.androidEnterpriseName || 'Android Enterprise'}>
      Android Enterprise
    </Badge>
  ) : (
    <Badge tone="red" title="Android Enterprise is active but not configured">
      Provider not verified
    </Badge>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand-700 focus:shadow-lg"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-slate-900 bg-gradient-to-b from-slate-900 to-slate-950 lg:flex">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] animate-fade-in"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-slate-900 shadow-2xl animate-slide-in-right">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-50/85 backdrop-blur">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-200/70 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">{title}</p>
                <p className="hidden text-[11px] text-slate-400 sm:block">Phone Rental Management System</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {providerPill}
              <span
                className="hidden h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white sm:flex lg:hidden"
                title={admin?.name}
              >
                {initials(admin?.name)}
              </span>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 pb-12 pt-6 sm:px-6 lg:px-8 lg:pt-8">
          <div className="mx-auto w-full max-w-[1400px]">
            <Outlet />
          </div>
        </main>

        <footer className="border-t border-slate-200 px-4 py-4 text-center text-xs text-slate-400 sm:px-6 lg:px-8">
          PRMS · Legitimate company-owned device management only — no hidden tracking, keylogging, or private content
          monitoring.
        </footer>
      </div>
    </div>
  );
}
