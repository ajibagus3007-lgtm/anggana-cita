import { Settings } from 'lucide-react';
import { ModulePlaceholder } from '@/components/ui/ModulePlaceholder';

export default function SettingsPage() {
  return (
    <ModulePlaceholder
      title="Settings"
      subtitle="Akun pemilik, sesi aman, dan preferensi sistem"
      stageLabel="Tahap 2 (P0)"
      description="Pengaturan akun dan sistem dipisahkan dari navigasi aktivitas harian sesuai spesifikasi UI/UX v1.2b."
      icon={<Settings className="h-6 w-6" aria-hidden="true" />}
      nextNotes={[
        'Integrasi login/logout Supabase Auth pada Tahap 2.',
        'Pengaturan zona waktu tampilan (Asia/Jakarta) dan preferensi reduced-motion.'
      ]}
    />
  );
}
