import React from 'react';
import { motion } from 'motion/react';
import { LogOut, Building2, Factory, Store, Menu } from 'lucide-react';
import { ASSETS } from '../data/demoData';
import type { UserRole } from '../types/bunon';

interface TopBarProps {
  visible: boolean;
  role: UserRole;
  onRoleChange: (role: UserRole) => void;
  onOpenMenu: () => void;
  onLogout: () => void;
}

const WORKSPACE_TABS: {
  id: UserRole;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'exporter', label: 'Exporter Dashboard', icon: Building2 },
  { id: 'factory', label: 'Factory Dashboard', icon: Factory },
  { id: 'marketplace', label: 'Marketplace', icon: Store },
];

export const TopBar: React.FC<TopBarProps> = ({
  visible,
  role,
  onRoleChange,
  onOpenMenu,
  onLogout,
}) => {
  return (
    <header
      data-testid="top-nav-bar"
      data-hidden={visible ? 'false' : 'true'}
      className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ease-out will-change-transform ${
        visible
          ? 'translate-y-0 opacity-100 pointer-events-auto'
          : '-translate-y-full opacity-0 pointer-events-none'
      }`}
    >
      <div className="bg-[#3F4D32]/95 backdrop-blur-md border-b border-[#E5D9C3]/20 shadow-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Left: Three-Bar Menu Button + Official Bunon Logo + Tagline */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={onOpenMenu}
              aria-label="Open workspace menu"
              className="h-10 w-10 rounded-xl bg-[#2F3A25] hover:bg-[#242D1C] border border-[#E5D9C3]/20 flex items-center justify-center text-[#F5EFE4] transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="h-10 w-10 rounded-xl bg-[#F5EFE4] p-0.5 flex items-center justify-center shadow-xs shrink-0 overflow-hidden">
              <img
                src={ASSETS.logo}
                alt="Bunon (বুনন) emblem logo"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain scale-[1.22]"
              />
            </div>
            <div className="hidden sm:block leading-tight">
              <span className="font-editorial text-lg font-semibold text-[#F5EFE4] tracking-tight whitespace-nowrap">
                Bunon <span className="font-bangla font-medium text-[#F5EFE4]/90">বুনন</span>
              </span>
              <span className="block text-[11px] text-[#F5EFE4]/75 whitespace-nowrap">
                Trust Layer for Garment Subcontracting
              </span>
            </div>
          </div>

          {/* Right: Role Switcher Toggle (Exporter | Factory | Marketplace) + Log Out */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Switch workspace view"
              className="inline-flex items-center rounded-xl bg-[#2F3A25] p-1 border border-[#E5D9C3]/15"
            >
              {WORKSPACE_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = role === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onRoleChange(tab.id)}
                    aria-pressed={active}
                    className={`relative inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'text-white' : 'text-[#F5EFE4]/80 hover:text-[#F5EFE4]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="activeWorkspacePill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-[#B76E50] shadow-xs"
                      />
                    )}
                    <Icon className="relative z-10 w-3.5 h-3.5" aria-hidden="true" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Log Out and return to Login Page"
              className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[#F5EFE4]/85 hover:text-[#F5EFE4] hover:bg-[#2F3A25] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Log Out</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
