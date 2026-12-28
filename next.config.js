/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS Next config. */
/** @type {import('next').NextConfig} */
const fs = require('node:fs')
const path = require('node:path')
const allowedDevOrigins = (process.env.NEXT_ALLOWED_DEV_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

const nextConfig = {
  env: {
    NEXT_PUBLIC_COMMUNITY_CLIENT_VERSION: require('./package.json').version,
    // The packaged loader must not need another local HTTP request to animate.
    NEXT_PUBLIC_COMMUNITY_BUCKET_SPRITE: 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname, 'public/community-loading-bucket.svg')).toString('base64'),
  },
  // 只在 EXPORT=true 时启用静态导出（避免 dev server 报非页面路由的错）
  ...(process.env.EXPORT === 'true' ? { output: 'export' } : {}),
  ...(allowedDevOrigins.length ? { allowedDevOrigins } : {}),
  images: { unoptimized: true },
  trailingSlash: true,
  // basePath 由 GitHub Actions 传入 NEXT_PUBLIC_BASE_PATH 环境变量
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
  assetPrefix: process.env.NEXT_PUBLIC_BASE_PATH
    ? `${process.env.NEXT_PUBLIC_BASE_PATH}/`
    : undefined,
}

module.exports = nextConfig
