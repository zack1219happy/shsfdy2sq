/* ============================================
   表情右键菜单 — 渲染出来的表情 / 表情包卡片通用
   --------------------------------------------
   - 普通用户右键「违规表情」占位 → 什么都不弹
   - 管理员右键「违规表情」占位 → 只给「解禁」
   - 别人的表情 → 「加入我的表情」；在包里再加「添加整个表情包」
   - 订阅来的包与自己的东西 → 不给添加项
   ============================================ */
'use client'

import { isAdminRole } from '@/lib/permissions'
import { useMenuSource, type MenuItem } from '@/components/ContextMenu'
import type { RefObject } from 'react'
import { getSession } from '@/lib/auth'
import { showErrorToast, showSuccessToast, showWarningToast } from '@/lib/toast'
import { copyEmoji, getLibrarySync, currentUserId, subscribePack, unbanEmoji } from '@/lib/emoji/store'
import { presentEmojiName, presentPackName } from '@/components/EmojiDialogHost'
import type { EmojiTarget } from '@/lib/emoji/types'

const HOLDER_SELECTOR = '[data-emoji-name],[data-emoji-banned],[data-pack-source-user]'

function isAdminUser(): boolean {
  const role = getSession()?.role
  return isAdminRole(role)
}

function readTarget(holder: Element): { target: EmojiTarget; packCard: boolean } | null {
  if (holder.getAttribute('data-pack-source-user') !== null) {
    return {
      packCard: true,
      target: {
        name: holder.getAttribute('data-pack-name') || '',
        pack: null,
        packId: holder.getAttribute('data-pack-id'),
        packSourceName: holder.getAttribute('data-pack-source-name') ?? null,
        hash: null,
        url: null,
        sourceUserId: holder.getAttribute('data-pack-source-user'),
        banned: false,
      },
    }
  }
  const holder2 = holder.closest('[data-emoji-name],[data-emoji-banned]')
  if (!holder2) return null
  return {
    packCard: false,
    target: {
      name: holder2.getAttribute('data-emoji-name') || '',
      pack: holder2.getAttribute('data-emoji-source-pack'),
      packId: holder2.getAttribute('data-emoji-source-pack-id'),
      packSourceName: holder2.getAttribute('data-emoji-source-pack-name'),
      hash: holder2.getAttribute('data-emoji-hash'),
      url: holder2.getAttribute('data-emoji-url'),
      sourceUserId: holder2.getAttribute('data-emoji-source-user'),
      banned: holder2.getAttribute('data-emoji-banned') === '1',
    },
  }
}

/** 这个包是不是我库里的（自己创建的或已订阅的） */
function isMyPack(packId: string | null): boolean {
  if (!packId) return false
  const lib = getLibrarySync(currentUserId())
  if (!lib) return false
  return lib.packs.some((p) => p.id === packId)
}

/** 这个表情是不是我库里的 */
function isMyEmoji(name: string, packName: string | null): boolean {
  const lib = getLibrarySync(currentUserId())
  if (!lib) return false
  if (packName) {
    const pack = lib.packs.find((p) => p.name === packName || p.source_name === packName)
    return pack ? pack.emojis.some((e) => e.name === name) : false
  }
  return lib.emojis.some((e) => e.name === name)
}

function hasMenuAction(target: EmojiTarget, packCard: boolean, isAdmin: boolean): boolean {
  if (target.banned) return isAdmin

  const mine = target.sourceUserId === currentUserId()
    || (target.packId !== null && isMyPack(target.packId))
    || (!packCard && isMyEmoji(target.name, target.packSourceName ?? target.pack))
  return !mine
}

/** 我库里已占用的名字（表情名 + 包名），用于撞名红框 */
function myTakenNames(): string[] {
  const lib = getLibrarySync(currentUserId())
  if (!lib) return []
  return [...lib.emojis.map((e) => e.name), ...lib.packs.map((p) => p.name)]
}

/**
 * 给一块渲染出来的内容挂表情右键菜单。
 * 返回的 menu 由调用方渲染（固定定位，不受容器裁剪）。
 */
export function useEmojiContextMenu(ref: RefObject<HTMLElement | null>): null {
  useMenuSource(ref, element => {
    const holder = element.closest(HOLDER_SELECTOR)
    if (!holder || !ref.current?.contains(holder)) return null
    if (element.closest("button,a,input,textarea,select") && holder.hasAttribute("data-pack-source-user")) return null
    const parsed = readTarget(holder)
    if (!parsed) return null
    const { target, packCard } = parsed
    const admin = isAdminUser()
    // A recognized emoji always owns the gesture, even if no action is available.
    // Never fall through to a containing message's actions.
    if (!getSession() || !hasMenuAction(target, packCard, admin)) return []
    const items: MenuItem[] = []
    if (target.banned) {
      if (admin && target.hash) items.push({ label: '解禁这个表情', action: async () => {
        try { await unbanEmoji(target.hash!); showSuccessToast('已解禁，这个表情恢复显示') }
        catch (e) { showErrorToast((e as Error).message || '解禁失败') }
      }})
      return items
    }
    if (!packCard && target.sourceUserId) items.push({ label: '加入我的表情', action: async () => {
      const name = await presentEmojiName(target.name, myTakenNames())
      if (!name) return
      try {
        await copyEmoji({ sourceUserId: target.sourceUserId!, name: target.name, packName: target.packSourceName ?? target.pack, newName: name })
        showSuccessToast('已加入我的表情')
      } catch (e) { showErrorToast((e as Error).message || '添加失败') }
    }})
    if (packCard || target.packId !== null) items.push({ label: packCard ? '添加' : '添加整个表情包', action: async () => {
      if (!target.packId) { showWarningToast('找不到这个表情包，请刷新后再试'); return }
      const label = target.packSourceName ?? target.pack ?? target.name
      const name = await presentPackName(label, myTakenNames())
      if (!name) return
      try { await subscribePack(target.packId, name); showSuccessToast('已添加整个表情包') }
      catch (e) { showErrorToast((e as Error).message || '添加失败') }
    }})
    return items
  }, 10)
  return null
}
