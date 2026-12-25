'use client'

import { isOfflineConnection } from '@/lib/offline'

import { supabase } from '@/lib/supabase'
import { getSession } from '@/lib/auth'
import { SHANGHAI_TIME_ZONE, SUPABASE_URL } from '@/lib/constants'

export const MAX_FILE_SIZE = 200 * 1024 * 1024
export { EXPIRING_FILE_THRESHOLD } from '@/lib/constants'
// 与现有服务端文件槽规则一致；此处仅供界面说明。
export const FILE_EXPIRY_MINUTES = 30

export interface FileSlot {
  id: string
  share_token: string
  original_name: string
  mime_type: string
  size_bytes: number
  status: 'active' | 'replaced' | 'expired'
  uploaded_at: string
  expires_at: string | null
}

interface PrepareResponse {
  fileId: string
  storagePath: string
  token: string
}

interface FinalizeResponse {
  fileId: string
  shareToken: string
  url: string
  expiresAt: string | null
}

const gatewayUrl = (path: string) => {
  const base = SUPABASE_URL
  if (!base) throw new Error('缺少 Supabase URL')
  return `${base.replace(/\/$/, '')}/functions/v1/file-gateway${path}`
}

export function getFileDownloadUrl(shareToken: string): string {
  return gatewayUrl(`/download/${encodeURIComponent(shareToken)}`)
}

export async function getMyFileSlot(): Promise<FileSlot | null> {
  const { data, error } = await supabase.rpc('get_my_file_slot')
  if (error) throw new Error('获取文件槽状态失败：' + error.message)
  return ((data ?? []) as FileSlot[])[0] ?? null
}

async function gatewayError(error: unknown, fallback: string): Promise<Error> {
  if (error && typeof error === 'object' && 'context' in error && error.context instanceof Response) {
    try {
      const body = await error.context.clone().json()
      if (typeof body?.error === 'string') return new Error(body.error)
    } catch { /* fall back to transport error */ }
  }
  return new Error(error instanceof Error ? error.message : fallback)
}

export async function uploadUserFile(file: File): Promise<FinalizeResponse> {
  if (!getSession()) throw new Error('请先登录')
  if (typeof navigator !== 'undefined' && isOfflineConnection()) throw new Error('当前离线，无法上传文件')
  if (file.size < 1) throw new Error('文件不能为空')
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`文件超过 ${MAX_FILE_SIZE / (1024 * 1024)}MB 限制（当前 ${formatBytes(file.size)}）`)
  }

  const { data: prepared, error: prepareError } = await supabase.functions.invoke<PrepareResponse>(
    'file-gateway',
    {
      body: {
        action: 'prepare',
        originalName: file.name,
        mimeType: file.type || 'application/octet-stream',
      },
    },
  )
  if (prepareError || !prepared) {
    throw await gatewayError(prepareError, '准备上传失败')
  }

  const { error: uploadError } = await supabase.storage
    .from('files')
    .uploadToSignedUrl(prepared.storagePath, prepared.token, file)
  if (uploadError) throw new Error('文件上传失败：' + uploadError.message)

  const body = {
    action: 'finalize',
    fileId: prepared.fileId,
    storagePath: prepared.storagePath,
    originalName: file.name,
    mimeType: file.type || 'application/octet-stream',
  }
  // The server uses fileId as the idempotency key. A lost response must
  // retry registration, not replace the object with a second upload.
  let result = await supabase.functions.invoke<FinalizeResponse>('file-gateway', { body })
  const context = result.error && 'context' in result.error ? result.error.context : undefined
  if ((!result.data || result.error) && !isOfflineConnection() &&
      (!(context instanceof Response) || context.status >= 500)) {
    result = await supabase.functions.invoke<FinalizeResponse>('file-gateway', { body })
  }
  if (result.error || !result.data) {
    throw await gatewayError(result.error, '完成文件登记失败')
  }
  return result.data
}

export async function getFileLinkStatuses(tokens: string[]): Promise<Map<string, { status: string; expires_at: string | null }>> {
  const unique = [...new Set(tokens)]
  const statuses = new Map<string, { status: string; expires_at: string | null }>()
  // 单次 RPC 最多查询 100 个；分批查询而不是截断长正文中的附件。
  const batchSize = 100
  for (let i = 0; i < unique.length; i += batchSize) {
    try {
      const { data, error } = await supabase.rpc('get_file_link_statuses', {
        p_share_tokens: unique.slice(i, i + batchSize),
      })
      if (error) continue
      for (const row of (data ?? []) as Array<{ share_token: string; status: string; expires_at: string | null }>) {
        statuses.set(row.share_token, { status: row.status, expires_at: row.expires_at })
      }
    } catch { /* 保留其他批次的结果；未知附件仍然可点击 */ }
  }
  return statuses
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatExpiry(expiresAt: string | null): string {
  if (!expiresAt) return '长期保存'
  return `将于 ${new Date(expiresAt).toLocaleString('zh-CN', {
    timeZone: SHANGHAI_TIME_ZONE,
    hour12: false,
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} 过期`
}
