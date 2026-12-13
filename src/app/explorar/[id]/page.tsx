import type { Metadata } from 'next';
import { VehicleDetailWorkspace } from '@/components/domain/vehicle-detail-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Ficha técnica',
};

export default async function ExplorarVehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <PageReveal>
      <VehicleDetailWorkspace vehicleId={id} />
    </PageReveal>
  );
}
