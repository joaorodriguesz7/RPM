import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { SimulatorsWorkbench } from '@/components/simulators/simulators-workbench';
import { PageReveal } from '@/components/ui/motion-provider';
import { getCatalogService } from '@/modules/catalog/application/catalog-service';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import type { VehicleDetailResponse } from '@/shared/api-contracts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Simuladores',
};

function parseInitialVehicleId(raw: string | string[] | undefined): string | undefined {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = candidate?.trim() ?? '';
  if (!trimmed) return undefined;
  const parsed = VehicleIdParamSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : undefined;
}

export default async function SimuladoresPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string | string[] }>;
}) {
  const resolvedParams = await searchParams;
  const initialVehicleId = parseInitialVehicleId(resolvedParams?.v);

  let initialVehicleDetail: VehicleDetailResponse['data'] | undefined;
  if (initialVehicleId) {
    try {
      const response = await getCatalogService().getVehicleDetail(initialVehicleId, randomUUID());
      initialVehicleDetail = response.data;
    } catch {
      initialVehicleDetail = undefined;
    }
  }

  return (
    <PageReveal>
      <PageHeader
        title="Simuladores"
        description="Planeje financiamento, amortização extraordinária, consórcio, combustível e custo de propriedade com memória de cálculo determinística e sem recomendações comerciais."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Simuladores' }]}
        statusLabel="Motores auditados · Base real"
        statusVariant="verified"
      />
      <SimulatorsWorkbench
        initialVehicleId={initialVehicleId}
        initialVehicleDetail={initialVehicleDetail}
      />
    </PageReveal>
  );
}
