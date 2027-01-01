import type { NextConfig } from "next";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
const proxyTarget = process.env.GATEWAY_PROXY_TARGET || apiUrl;

const nextConfig: NextConfig = {
  devIndicators: false,
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // Self-contained server bundle for the VM (IndooChat-backend/deploy/deploy-web.sh).
  output: "standalone",
  images: {
    unoptimized: true,
  },
  // The Signal library's curve code is Node-only (fs); the browser never reads it.
  webpack(config, { isServer }) {
    if (!isServer) {
      config.resolve = config.resolve ?? {};
      config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false, path: false, crypto: false };
      config.output = config.output ?? {};
      config.output.chunkLoadTimeout = 120000;
    }
    return config;
  },
  async rewrites() {
    return [
      {
        source: "/api/gateway/:path*",
        destination: `${proxyTarget}/:path*`,
      },
    ];
  },
};

export default nextConfig;

