/**
 * 共享常量
 */

/** GitHub Pages / 自定义部署的基础路径 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || ''
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
export const SHANGHAI_TIME_ZONE = 'Asia/Shanghai'

/** UUID 文本格式（不限制 UUID 版本）。 */
export const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
export const UUID_RE = new RegExp(`^${UUID_PATTERN}$`, 'i')

/** Long-term attachment limit; larger uploads expire after 30 minutes. */
export const EXPIRING_FILE_THRESHOLD = 100 * 1024 * 1024
