'use client';

import { ErrorState } from '@/components/ui/StateViews';
import { Button } from '@/components/ui/Button';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      title="Halaman gagal dimuat"
      description={error.message || 'Terjadi kesalahan internal pada tampilan.'}
      action={
        <Button variant="primary" size="sm" onClick={() => reset()}>
          Coba muat ulang
        </Button>
      }
    />
  );
}
