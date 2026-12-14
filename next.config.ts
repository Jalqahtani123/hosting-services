import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/client", "bcryptjs", "nodemailer", "ssh2", "qrcode"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  images: { unoptimized: true },
};

export default nextConfig;
