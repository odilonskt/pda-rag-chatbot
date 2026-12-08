import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // extensão nativa (.dylib/.so) do sqlite-vec: não empacotar
  serverExternalPackages: ["sqlite-vec"],
};

export default nextConfig;
