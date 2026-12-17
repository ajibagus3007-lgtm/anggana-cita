import Link from 'next/link';
import { Compass } from 'lucide-react';
import { EmptyState } from '@/components/ui/StateViews';
import { Button } from '@/components/ui/Button';

export default function NotFound() {
  return (
    <EmptyState
      icon={<Compass className="h-6 w-6" aria-hidden="true" />}
      title="Halaman tidak ditemukan"
      description="Rute yang Anda buka belum tersedia di Anggana Cita. Kembali ke Home untuk melihat modul yang tersedia."
      action={
        <Link href="/">
          <Button variant="primary" size="sm">
            Kembali ke Home
          </Button>
        </Link>
      }
    />
  );
}
