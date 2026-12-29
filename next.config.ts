import type { NextConfig } from 'next';
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  outputFileTracingRoot: process.cwd(),
  distDir: process.env.NEXT_BUILD_DIR || '.next',
  serverExternalPackages: ['mongoose'],
};
export default config;
