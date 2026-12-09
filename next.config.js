const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,

  // Don't have `next dev` write AGENTS.md; CLAUDE.md points at the bundled docs.
  agentRules: false,

  typescript: {
    ignoreBuildErrors: true,
  },

  // The grex preview image reads its fonts at runtime, by a path the build's
  // file tracing can't follow.
  outputFileTracingIncludes: {
    '/api/og/grex/*': ['./assets/fonts/**/*'],
  },

  // Lets any stylesheet `@use 'theme' as t;` (styles/_theme.scss).
  sassOptions: {
    loadPaths: [path.join(__dirname, 'styles')],
  },
};

module.exports = nextConfig;
