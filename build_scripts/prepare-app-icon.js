const fs = require('node:fs/promises')
const path = require('node:path')
const sharp = require('sharp')

const root = path.resolve(__dirname, '..')
const source = path.join(root, 'public', 'logo.png')
const outputDir = path.join(root, 'build_resources')
const output = path.join(outputDir, 'community-icon.png')

async function main() {
  await fs.mkdir(outputDir, { recursive: true })
  await sharp(source)
    .resize(480, 480, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .extend({
      top: 16,
      bottom: 16,
      left: 16,
      right: 16,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toFile(output)

  const metadata = await sharp(output).metadata()
  if (metadata.width !== 512 || metadata.height !== 512 || !metadata.hasAlpha) {
    throw new Error('社区图标必须是带透明背景的 512×512 PNG')
  }
  console.log(`[prepare-app-icon] 已从 public/logo.png 生成 ${path.relative(root, output)}`)
}

main().catch((error) => {
  console.error('[prepare-app-icon] 图标生成失败：', error)
  process.exitCode = 1
})
