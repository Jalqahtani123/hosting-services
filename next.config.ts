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
  async redirects() {
    // The dashboard used to carry a second copy of the order page; the builder lives at /configure (the query string is forwarded).
    return [{ source: "/dashboard/deploy", destination: "/configure", permanent: false }];
  },
  webpack(config) {
    // webpack's default md4 hash runs as WebAssembly and crashes the build on some content under Node 22
    // ("Cannot read properties of undefined (reading 'length')" in WasmHash). Node's native sha256 does not.
    config.output.hashFunction = "sha256";
    // Tailwind registers the project root as a webpack context dependency, so webpack hashes everything under it. Local agent
    // worktrees under .claude contain symlinks (…/node_modules) that resolve to an entry with no hash, which crashes the build with
    // "The "data" argument must be of type string… Received undefined" in hash.update(). Treat .claude as immutable so it is skipped.
    config.snapshot = { ...config.snapshot, immutablePaths: [...(config.snapshot?.immutablePaths ?? []), path.join(__dirname, ".claude")] };
    return config;
  },
};

export default nextConfig;
