import { UUID_PATTERN } from './constants'
import type { NotificationType } from '@/types/gist'

export interface NotificationSummaryInput {
  from_username: string | null
  page: string
  excerpt: string | null
  type: NotificationType
  target_title: string | null
}

export type NotificationTargetKind = 'forum' | 'plaza' | 'wish' | 'wiki' | 'user' | 'agreement' | 'dm' | 'emoji'

export interface NotificationTarget {
  kind: NotificationTargetKind
  key: string
  canonicalPage: string
}

const MODERATION_ROUTE_PATTERNS: Partial<Record<NotificationType, RegExp>> = {
    wiki_revision_pending: new RegExp(String.raw`^admin/revisions\?id=(${UUID_PATTERN})$`, 'i'),
    wiki_page_request_pending: new RegExp(String.raw`^admin/revisions\?tab=requests&rid=(${UUID_PATTERN})$`, 'i'),
    tag_submission_pending: new RegExp(String.raw`^user/shop\?submission=(${UUID_PATTERN})$`, 'i'),
}

function clean(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function isModerationNotificationType(type: NotificationType): boolean {
    return Object.prototype.hasOwnProperty.call(MODERATION_ROUTE_PATTERNS, type)
}

/** Build a same-site link for the supported review-notification destinations. */
export function getModerationNotificationHref(
    type: NotificationType,
    page: string | null | undefined,
    basePath: string,
    cacheBust: number,
): string | undefined {
    const route = clean(page)
    const routePattern = isModerationNotificationType(type) ? MODERATION_ROUTE_PATTERNS[type] : undefined
    if (!route || !routePattern?.test(route)) return undefined

    const prefix = basePath.replace(/\/+$/, '')
    return `${prefix}/${route}&_=${cacheBust}`
}

// 旧格式必须在对应的新格式前匹配。
const NOTIFICATION_TARGET_ROUTES: ReadonlyArray<readonly [string, NotificationTargetKind, string]> = [
  ['forum/post?id=', 'forum', 'forum/'],
  ['forum/', 'forum', 'forum/'],
  ['plaza/post?slug=', 'plaza', 'plaza/'],
  ['plaza/', 'plaza', 'plaza/'],
  ['wishes/', 'wish', 'wishes/'],
  ['user/', 'user', 'user/'],
  ['wiki/', 'wiki', 'wiki/'],
  ['agreement/', 'agreement', 'agreement/'],
  ['dm/', 'dm', 'dm?conv='],
]

/** 将新旧两种通知页面格式统一成详情页所需的目标。 */
export function getNotificationTarget(page: string | null | undefined): NotificationTarget | null {
  const value = clean(page)
  if (!value) return null

  for (const [prefix, kind, canonicalPrefix] of NOTIFICATION_TARGET_ROUTES) {
    if (!value.startsWith(prefix)) continue
    const key = decode(value.slice(prefix.length))
    return key ? { kind, key, canonicalPage: canonicalPrefix + key } : null
  }

  if (value === 'emoji') {
    return { kind: 'emoji', key: '', canonicalPage: 'user/emoji' }
  }

  return null
}

function targetNoun(target: NotificationTarget | null): string {
  if (!target) return '内容'
  if (target.kind === 'forum') return '帖子'
  if (target.kind === 'plaza') return '文章'
  if (target.kind === 'wish') return '许愿'
  if (target.kind === 'wiki') return '页面'
  if (target.kind === 'agreement') return '公告'
  if (target.kind === 'dm') return '私信'
  if (target.kind === 'emoji') return '表情包'
  return '主页'
}

function ensureContext(
  message: string,
  actor: string,
  target: NotificationTarget | null,
  title: string,
): string {
  let result = message
  const alreadyDescribesTargetAction = Boolean(title && result.includes(title) && /投了|奖励|获得/.test(result))
  if (!result.includes(actor) && !(actor !== '系统' && alreadyDescribesTargetAction)) {
    result = `${actor}：${result}`
  }
  if (title && !result.includes(title)) {
    result += `（${targetNoun(target)}《${title}》）`
  }
  return result
}

/**
 * 生成通知中心展示的完整摘要。
 * 旧通知的 excerpt 可能已经包含标题或发送人，因此这里只补缺失信息，避免重复拼接。
 */
export function formatNotificationSummary(notification: NotificationSummaryInput): string {
  const actor = clean(notification.from_username) || '系统'
  const message = clean(notification.excerpt) || '有新的通知'
  const title = clean(notification.target_title)
  const target = getNotificationTarget(notification.page)
  const noun = targetNoun(target)
  const titledTarget = title ? `${noun}《${title}》` : `你的${noun}`

  switch (notification.type) {
    case 'wiki_revision_pending':
      return `${actor}提交了页面编辑待审核：${message}`
    case 'wiki_page_request_pending':
      return `${actor}申请新建页面待审核：${message}`
    // 审核结果通知的 excerpt 本身就是「你在页面「X」的编辑已通过审核 ✅，获得 5 积分」，
    // 由数据库写好，直接展示即可，不需要再加发送人前缀。
    case 'wiki_review_approved':
    case 'wiki_review_rejected':
      return message
    case 'tag_submission_pending':
      return `${actor}申请创建标签：${message}`
    case 'tag_review_result':
      return `管理员 ${actor} 已审核你的${message}`
    case 'new_follower':
      return `${actor}关注了你`
    case 'benben_like':
      return `${actor}赞了你的犇犇`
    case 'moderation_reviewed':
      return `管理员 ${actor} 已审核${message}`
    case 'follow_new_post':
      return `${actor}发布了帖子：${message}`
    case 'follow_new_article':
      return `${actor}发布了文章：${message}`
    case 'follow_new_benben':
      return `${actor}发布了犇犇：${message}`
    case 'wish_new':
      return `${actor}提交了新的许愿：${title || message}`
    case 'comment_reply':
      return `${actor}${title ? `在${titledTarget}下` : ''}回复了你：${message}`
    case 'page_owner':
      return `${actor}${title ? `在${titledTarget}下` : ''}留言：${message}`
    case 'user_message':
      return `${actor}在你的主页留言：${message}`
    case 'forum_reply':
      return `${actor}在${titledTarget}下回复了你：${message}`
    case 'wish_reply':
      return `${actor}在${titledTarget}下回复了你：${message}`
    case 'forum_like':
      return `${actor}赞了你的${title ? `${noun}《${title}》` : noun}`
    case 'plaza_like':
      return `${actor}赞了你的文章${title ? `《${title}》` : ''}`
    case 'wish_status_update':
      return `${actor}更新了${titledTarget}：${message}`
    case 'forum_post_update':
      return `${actor}更新了你的${title ? `${noun}《${title}》` : noun}：${message}`
    case 'bounty_award':
      return message || '获得悬赏奖励'
    case 'plaza_tip':
      return ensureContext(message, actor, target, title)
    case 'forum_own_post':
      if (target?.kind === 'plaza' || /奖励|获得|投了/.test(message)) {
        return ensureContext(message, actor, target, title)
      }
      return `${actor}在${titledTarget}下发布了新动态：${message}`
    case 'dm':
      return `${actor}给你发来私信：${message}`
    case 'mention':
      return `${actor}在${titledTarget}里提到了你：${message}`
    case 'mention_edit':
      return `${actor}编辑了${titledTarget}，再次提到了你：${message}`
    case 'emoji_pack_deleted':
      return message
    default:
      return ensureContext(message, actor, target, title)
  }
}
