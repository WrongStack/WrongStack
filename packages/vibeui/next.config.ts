import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  poweredByHeader: false,
  reactStrictMode: true,
  images: { unoptimized: true },
  transpilePackages: ['@wrongstack/project-surfaces', '@wrongstack/webui-protocol'],
};

export default nextConfig;
