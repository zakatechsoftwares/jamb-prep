// Forward same-origin /api requests server-side to the real
// API. That's what lets the API skip a `cors` dependency entirely: the
// browser never makes a cross-origin request in the first place.
const apiBaseUrl = process.env.API_BASE_URL ?? 'http://localhost:3000';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: '/api/review/:path*', destination: `${apiBaseUrl}/review/:path*` },
      { source: '/api/content-lead/:path*', destination: `${apiBaseUrl}/content-lead/:path*` },
      { source: '/api/briefs/:path*', destination: `${apiBaseUrl}/briefs/:path*` },
      {
        source: '/api/illustration-tickets/:path*',
        destination: `${apiBaseUrl}/illustration-tickets/:path*`,
      },
    ];
  },
};

export default nextConfig;
