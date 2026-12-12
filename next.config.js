const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,

  // Don't have `next dev` write AGENTS.md; CLAUDE.md points at the bundled docs.
  agentRules: false,

  typescript: {
    ignoreBuildErrors: true,
  },

  // Fonts the grex preview image reads at runtime.
  outputFileTracingIncludes: {
    '/api/og/grex/*': ['./assets/fonts/**/*'],
  },

  // Lets any stylesheet `@use 'theme' as t;` (styles/_theme.scss).
  sassOptions: {
    loadPaths: [path.join(__dirname, 'styles')],
  },

  // Registrant pages became people pages, which also cover originators.
  async redirects() {
    return [
      {
        source: '/registrant/:name',
        destination: '/people/:name',
        permanent: true,
      },
    ];
  },
};

module.exports = nextConfig;
