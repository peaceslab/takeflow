import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 已保存的品牌示例可能仍使用旧版资源地址。
  async redirects() {
    return [{ source: "/takeflow-logo-:variant(white|black|blue).png", destination: "/api/brand/reference", permanent: true }];
  },
  // agent-skills 运行时读 skills 目录，静态追踪已关掉，这里显式打包进去。
  outputFileTracingIncludes: {
    "/api/skills": ["./skills/**/*", "./skill-catalog/**/*"],
    "/api/agent": ["./skills/**/*"],
  },
  turbopack: {
    root: path.join(__dirname, "../.."),
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    serverActions: {
      bodySizeLimit: "64mb",
    },
    proxyClientMaxBodySize: "64mb",
  },
};

export default nextConfig;
