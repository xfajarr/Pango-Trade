import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  async rewrites() {
    const authApiOrigin = process.env.PANGO_API_ORIGIN;
    if (!authApiOrigin) return [];
    const upstream = new URL(authApiOrigin);
    if (!["http:", "https:"].includes(upstream.protocol) || upstream.origin !== authApiOrigin) {
      throw new Error("PANGO_API_ORIGIN must be an HTTP(S) origin without a trailing slash");
    }
    return [
      { source: "/api/auth/:path*", destination: `${upstream.origin}/api/auth/:path*` },
      { source: "/api/faucet", destination: `${upstream.origin}/api/faucet` },
      { source: "/api/sim", destination: `${upstream.origin}/api/sim` },
    ];
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "coin-images.coingecko.com" }],
  },
};

export default nextConfig;
