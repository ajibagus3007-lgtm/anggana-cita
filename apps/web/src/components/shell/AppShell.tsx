'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Sparkles, X } from 'lucide-react';
import { MAIN_NAV_ITEMS, SETTINGS_NAV_ITEM, resolveNavMeta } from './nav-config';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const activeMeta = resolveNavMeta(pathname);
  const [tabletExpanded, setTabletExpanded] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  if (pathname === '/login') {
    return <>{children}</>;
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const mobilePrimaryItems = MAIN_NAV_ITEMS.filter((item) => item.mobilePrimary);

  return (
    <div className="min-h-screen flex bg-[var(--color-background)] text-[var(--color-text-primary)] overflow-x-clip">
      {/* Desktop & Tablet Sidebar (768px defaults to compact 80px rail to prevent card truncation) */}
      <aside
        aria-label="Navigasi utama"
        className={`hidden md:flex md:flex-col md:fixed md:inset-y-0 md:left-0 bg-[var(--color-surface)] border-r border-[var(--color-border)] z-30 transition-[width] duration-[var(--motion-normal)] ${
          tabletExpanded ? 'md:w-64' : 'md:w-20 lg:w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--color-border)] shrink-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] rounded-[var(--radius-small)]"
          >
            <span className="h-9 w-9 rounded-[var(--radius-small)] bg-[var(--color-brand)] text-white flex items-center justify-center font-bold text-sm shrink-0">
              AC
            </span>
            <span
              className={`min-w-0 truncate font-semibold text-[15px] text-[var(--color-text-primary)] ${
                tabletExpanded ? '' : 'md:hidden lg:inline'
              }`}
            >
              Anggana Cita
            </span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-1">
          {MAIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-3 px-3 min-h-11 rounded-[var(--radius-small)] text-sm font-medium transition-colors duration-[var(--motion-fast)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] ${
                  isActive
                    ? 'bg-[var(--color-surface-soft)] text-[var(--color-brand)]'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-background)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span
                  className={`truncate ${
                    tabletExpanded ? '' : 'md:hidden lg:inline'
                  }`}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--color-border)] shrink-0">
          <Link
            href={SETTINGS_NAV_ITEM.href}
            title={SETTINGS_NAV_ITEM.label}
            aria-current={pathname.startsWith(SETTINGS_NAV_ITEM.href) ? 'page' : undefined}
            className={`flex items-center gap-3 px-3 min-h-11 rounded-[var(--radius-small)] text-sm font-medium transition-colors duration-[var(--motion-fast)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] ${
              pathname.startsWith(SETTINGS_NAV_ITEM.href)
                ? 'bg-[var(--color-surface-soft)] text-[var(--color-brand)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-background)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <SETTINGS_NAV_ITEM.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span
              className={`truncate ${
                tabletExpanded ? '' : 'md:hidden lg:inline'
              }`}
            >
              {SETTINGS_NAV_ITEM.label}
            </span>
          </Link>
        </div>
      </aside>

      {/* Main Column */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-[var(--motion-normal)] ${
          tabletExpanded ? 'md:pl-64' : 'md:pl-20 lg:pl-64'
        }`}
      >
        {/* Topbar */}
        <header className="sticky top-0 z-20 h-16 chrome-translucent border-b border-[var(--color-border)] px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Mobile Drawer Trigger (44x44px touch target) */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="md:hidden h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-small)] border border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-soft)] active:scale-[0.97] cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            {/* Tablet Collapsible Trigger */}
            <button
              type="button"
              onClick={() => setTabletExpanded((v) => !v)}
              aria-label={tabletExpanded ? 'Ciutkan sidebar' : 'Perluas sidebar'}
              className="hidden md:inline-flex lg:hidden h-10 w-10 items-center justify-center rounded-[var(--radius-small)] border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-soft)] active:scale-[0.97] cursor-pointer"
            >
              {tabletExpanded ? (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <div className="min-w-0">
              <h1 className="text-base md:text-lg font-semibold text-[var(--color-text-primary)] truncate">
                {activeMeta.label}
              </h1>
              <p className="hidden sm:block text-xs text-[var(--color-text-secondary)] truncate">
                {activeMeta.description}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface-soft)] text-xs font-medium text-[var(--color-brand)]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>@aji ready</span>
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-10 px-3 rounded-[var(--radius-small)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-soft)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </header>

        {/* Centered Content Area */}
        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (translucent chrome + 44px+ hit targets) */}
      <nav
        aria-label="Navigasi cepat mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 chrome-translucent border-t border-[var(--color-border)] px-2 grid grid-cols-5 items-center"
      >
        {mobilePrimaryItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.href === '/'
              ? pathname === '/'
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-[var(--radius-small)] text-[11px] font-medium min-w-0 ${
                isActive
                  ? 'text-[var(--color-brand)]'
                  : 'text-[var(--color-text-secondary)]'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          aria-label="Menu lainnya"
          className="flex flex-col items-center justify-center gap-1 py-1.5 rounded-[var(--radius-small)] text-[11px] font-medium text-[var(--color-text-secondary)] cursor-pointer"
        >
          <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Menu</span>
        </button>
      </nav>

      {/* Mobile Drawer for All 9 Modules + Settings */}
      {mobileDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu semua modul"
        >
          <div
            className="fixed inset-0 bg-[#25243A]/40"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-[var(--color-surface)] h-full flex flex-col shadow-[var(--shadow-floating)] z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--color-border)]">
              <div className="flex items-center gap-2.5">
                <span className="h-8 w-8 rounded-[var(--radius-small)] bg-[var(--color-brand)] text-white flex items-center justify-center font-bold text-xs">
                  AC
                </span>
                <span className="font-semibold text-sm">Anggana Cita</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu"
                className="h-9 w-9 inline-flex items-center justify-center rounded-[var(--radius-small)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-soft)] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-1">
              {MAIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-small)] text-sm font-medium ${
                      isActive
                        ? 'bg-[var(--color-surface-soft)] text-[var(--color-brand)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-background)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="p-3 border-t border-[var(--color-border)]">
              <Link
                href={SETTINGS_NAV_ITEM.href}
                onClick={() => setMobileDrawerOpen(false)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-small)] text-sm font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-background)]"
              >
                <SETTINGS_NAV_ITEM.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{SETTINGS_NAV_ITEM.label}</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
