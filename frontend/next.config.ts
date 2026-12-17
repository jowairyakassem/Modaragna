import type { NextConfig } from 'next';
import { SERVICES, serviceUrl, type ServiceName } from '@modaragna/contracts';

/**
 * In development Next.js stands in for the gateway: /api/<prefix>/<path> goes to
 * the service with the prefix removed. In Docker, Caddy does the same routing
 * before requests reach Next.js, so these rewrites are never hit there.
 */
const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async redirects() {
    // Links in notifications sent before the camera screen moved.
    return [{ source: '/admin/cameras', destination: '/campus/cameras', permanent: true }];
  },
  // In demo mode (DEMO_IN_PROCESS=true, e.g. on Vercel) app/api/[service] answers these paths in-process.
  async rewrites() {
    if (process.env.DEMO_IN_PROCESS === 'true') return [];
    return {
      beforeFiles: (Object.keys(SERVICES) as ServiceName[]).map((name) => ({
        source: `/api/${SERVICES[name].prefix}/:path*`,
        destination: `${serviceUrl(name)}/:path*`,
      })),
    };
  },
  serverExternalPackages: ['@node-rs/argon2', 'pdfkit', 'nodemailer', 'postgres'],
  // The bundled services are loaded at run time, so tracing cannot see them: include them.
  outputFileTracingIncludes: process.env.DEMO_IN_PROCESS === 'true' ? { '/**': ['./demo/**'] } : {},
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          // A restrictive subset that does not depend on script nonces: no framing, no plugins,
          // no <base> hijacking, and forms may only post back to this site.
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        ],
      },
    ];
  },
};

export default config;
