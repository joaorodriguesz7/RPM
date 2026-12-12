import { NextResponse } from 'next/server';
import { isDatabaseConfigured } from '@/infrastructure/db/client';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    {
      status: 'ok',
      service: 'rpm',
      databaseConfigured: isDatabaseConfigured(),
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
