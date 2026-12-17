import type { MetadataRoute } from 'next';

/**
 * Private/personal access guard per ADR-0003 (Gate G1):
 * blocks search-engine indexing while FIPE redistribution rights remain under personal use.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
  };
}
