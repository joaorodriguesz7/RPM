import type { Metadata } from 'next';
import { HomeWorkspace } from '@/components/domain/home-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Início',
};

export default function HomePage() {
  return (
    <PageReveal>
      <HomeWorkspace />
    </PageReveal>
  );
}
