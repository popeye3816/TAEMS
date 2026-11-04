import type { NextConfig } from "next";

// 기본 보안 헤더 (HTTPS 강제, 다른 사이트에 끼워 넣기 금지, 파일 형식 추측 금지)
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 내부 서버용 Docker 이미지(Dockerfile)를 빌드할 때만 단독 실행 파일로 만든다. Vercel 빌드는 그대로.
  ...(process.env.TAEMS_STANDALONE ? { output: "standalone" as const } : {}),
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
