import { useState } from 'react';
import { Menu, RefreshCw, X } from 'lucide-react';

export type WorkspaceTab = 'map' | 'sar' | 'baselines' | 'routing' | 'data';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onPrimaryAction: () => void;
  isRefreshing: boolean;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'map', label: 'Mission Map' },
  { id: 'sar', label: 'SAR Inspector' },
  { id: 'baselines', label: 'Baselines B0–B2' },
  { id: 'routing', label: 'Routing Lab' },
  { id: 'data', label: 'Data & Plan' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onPrimaryAction,
  isRefreshing,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-[#1D2A3D] bg-[#070B12]/95 backdrop-blur-sm">
      <div className="flex h-full items-center justify-between gap-8 px-4 lg:px-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('map')}
          className="flex shrink-0 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          <img
            src="/argos-logo.svg"
            alt="ARGOS emblem"
            className="h-7 w-7 rounded-md"
          />
          <span className="whitespace-nowrap text-base font-bold tracking-[0.14em] text-[#E8F0FA]">
            ARGOS
          </span>
        </button>

        {/* Zone 2: 5 Clean Single-Line Navigation Links */}
        <nav
          aria-label="Primary Workspace"
          className="hidden h-full items-center gap-6 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-full shrink-0 items-center whitespace-nowrap text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-400 ${
                  active
                    ? 'text-[#E8F0FA]'
                    : 'text-[#8DA3BE] hover:text-[#D2E0F0]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 left-0 h-0.5 bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action + Mobile Menu Trigger */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onPrimaryAction}
            disabled={isRefreshing}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md bg-sky-500 px-3.5 py-2 text-xs font-semibold text-[#04101D] transition-colors duration-150 hover:bg-sky-400 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Syncing' : 'Refresh Feeds'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#1D2A3D] text-[#9CB0C9] hover:text-white md:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile Navigation"
          className="border-b border-[#1D2A3D] bg-[#0B111C] px-4 py-2 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex min-h-[44px] items-center justify-between rounded-md px-3 text-sm font-medium ${
                    active
                      ? 'bg-[#132033] text-sky-300'
                      : 'text-[#9CB0C9] hover:bg-[#101927] hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && <span className="font-mono text-xs text-sky-400">Active</span>}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}
