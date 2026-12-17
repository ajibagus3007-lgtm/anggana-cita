import type { ComponentType } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  CalendarDays,
  FolderKanban,
  HardDrive,
  HeartHandshake,
  Home,
  Inbox,
  Settings,
  Workflow,
} from 'lucide-react';

export interface NavItemConfig {
  href: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  mobilePrimary?: boolean;
}

export const MAIN_NAV_ITEMS: NavItemConfig[] = [
  {
    href: '/',
    label: 'Home',
    shortLabel: 'Home',
    description: 'Orientasi harian, fokus utama, dan status ringkas',
    icon: Home,
    mobilePrimary: true,
  },
  {
    href: '/assistant',
    label: 'Assistant',
    shortLabel: 'Anggana',
    description: 'Percakapan pribadi & command @aji',
    icon: Bot,
    mobilePrimary: true,
  },
  {
    href: '/projects',
    label: 'Projects',
    shortLabel: 'Projects',
    description: 'Proyek aktif, milestone, dan task terhubung',
    icon: FolderKanban,
    mobilePrimary: true,
  },
  {
    href: '/calendar',
    label: 'Calendar & Briefing',
    shortLabel: 'Calendar',
    description: 'Agenda harian, daily briefing, & pengingat',
    icon: CalendarDays,
  },
  {
    href: '/family-compass',
    label: 'Family Compass',
    shortLabel: 'Family',
    description: 'Ruang keluarga privat terenkripsi',
    icon: HeartHandshake,
  },
  {
    href: '/inbox',
    label: 'Inbox & Approval',
    shortLabel: 'Inbox',
    description: 'Universal inbox & persetujuan berbasis risiko',
    icon: Inbox,
    mobilePrimary: true,
  },
  {
    href: '/automation',
    label: 'Automation',
    shortLabel: 'Automation',
    description: 'Workflow n8n lokal & antrean job',
    icon: Workflow,
  },
  {
    href: '/knowledge-base',
    label: 'Knowledge Base',
    shortLabel: 'Knowledge',
    description: 'Structured memory & referensi pemilik',
    icon: BookOpen,
  },
  {
    href: '/storage',
    label: 'Storage',
    shortLabel: 'Storage',
    description: 'SSD, HDD arsip, Google Drive & backup drill',
    icon: HardDrive,
  },
  {
    href: '/system-monitor',
    label: 'System Monitor',
    shortLabel: 'Monitor',
    description: 'Kesehatan backend, n8n, Telegram poller & kuota AI',
    icon: Activity,
  },
];

export const SETTINGS_NAV_ITEM: NavItemConfig = {
  href: '/settings',
  label: 'Settings',
  shortLabel: 'Settings',
  description: 'Akun, keamanan sesi, dan preferensi sistem',
  icon: Settings,
};

export function resolveNavMeta(pathname: string): NavItemConfig {
  const all = [...MAIN_NAV_ITEMS, SETTINGS_NAV_ITEM];
  if (pathname === '/') return MAIN_NAV_ITEMS[0];
  return (
    all.find((item) => item.href !== '/' && pathname.startsWith(item.href)) ??
    MAIN_NAV_ITEMS[0]
  );
}
