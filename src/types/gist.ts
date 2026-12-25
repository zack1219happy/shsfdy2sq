export interface Comment {
  id: string
  page: string
  author: string
  content: string
  date: string
  parentId?: string
  status: 'pending' | 'approved' | 'rejected'
  userId?: string
  authorColor?: string
  deleted?: boolean
}

export interface CommentsData {
  [pageSlug: string]: Comment[]
}

export interface EditSuggestion {
  id: string
  page: string
  type: 'edit' | 'new'
  title: string
  content: string
  reason: string
  author: string
  date: string
  status: 'pending' | 'approved' | 'rejected'
}

/* ========== Forum Types ========== */

export interface ForumPost {
  id: string
  title: string
  content: string
  author_id: string
  author_username: string
  author_color: string | null
  created_at: string
  updated_at: string
  upvotes: number
  downvotes: number
  comment_count: number
  excluded_visibility?: string[] | null
  agent_visible?: boolean
  is_pinned?: boolean
  bounty?: import("@/lib/api/bounty").BountySummary
}

export interface UserInfo {
  id: string
  username: string
  name: string
  student_id?: string
  color?: string | null
}

export interface ForumComment {
  id: string
  post_id: string
  parent_id: string | null
  author_id: string
  author_username: string
  author_color: string | null
  content: string
  created_at: string
  deleted: boolean
}

export type NotificationType =
    | 'comment_reply'
    | 'page_owner'
    | 'forum_reply'
    | 'forum_post_update'
    | 'forum_own_post'
    | 'dm'
    | 'wish_reply'
    | 'wish_status_update'
    | 'wish_new'
    | 'forum_like'
    | 'plaza_like'
    | 'plaza_tip'
    | 'bounty_award'
    | 'user_message'
    | 'mention'
    | 'mention_edit'
    | 'emoji_pack_deleted'
    | 'wiki_revision_pending'
    | 'wiki_page_request_pending'
    | 'wiki_version'
    | 'wiki_review_approved'
    | 'wiki_review_rejected'
    | 'moderation_reviewed'
    | 'follow_new_post'
    | 'follow_new_article'
    | 'follow_new_benben'
    | 'tag_submission_pending'
    | 'tag_review_result'
    | 'new_follower'
    | 'benben_like'

export interface ForumNotification extends Notification {
  type: NotificationType
}

export type ForumView = 'list' | 'new' | 'post'

/* ========== Points Types — 积分相关类型 ========== */

export interface TodayProgress {
  checked_in: boolean
  comments_today: number
  posts_today: number
  total_points: number
}

export interface PointsTransaction {
  id: string
  amount: number
  reason: 'checkin' | 'comment' | 'forum_comment' | 'forum_post' | 'plaza_article' | 'wish_done' | 'purchase' | 'wish_payment' | 'admin_adjust' | 'tip' | 'tag_royalty' | 'benben' | 'wiki_reward' | 'bounty_escrow' | 'bounty_award' | 'bounty_refund'
  reference_id: string | null
  created_at: string
}

/** reason 中文映射 */
export const POINTS_REASON_LABEL: Record<string, string> = {
  checkin: '打卡',
  comment: '评论',
  forum_comment: '论坛评论',
  forum_post: '论坛发帖',
  bounty_escrow: '悬赏托管',
  bounty_award: '悬赏奖励',
  bounty_refund: '悬赏返还',
  admin_adjust: '管理员调整',
  plaza_article: '文章奖励',
  wish_done: '许愿完成',
  purchase: '商城消费',
  wish_payment: '许愿消费',
  tip: '文章打赏',
  tag_royalty: '标签分红',
  benben: '发射犇犇',
  wiki_reward: '审核奖励',
}

/* ========== Shop Types — 积分商城 ========== */

export interface ShopItem {
  id: string
  item_type: 'color' | 'tag'
  name: string
  value: string
  price: number
  tag_color: string | null
}

export interface UserPurchase {
  item_id: string
  item_type: 'color' | 'tag'
  name: string
  value: string
  tag_color: string | null
  purchased_at: string
}

/** 标签数据 — v: 显示文本, c: 颜色（null = 灰色） */
export interface TagData {
  v: string
  c: string | null
}

export interface UserDecoration {
  color: string | null
  tags: TagData[]
}

/** 自定义 tag 的商品 value（用于识别） */
export const CUSTOM_TAG_VALUE = '__custom__'

/* ========== Tag Submission Types — 标签投稿 ========== */

/** 标签投稿（待审核 / 已通过 / 已驳回） */
export interface TagSubmission {
  id: string
  author_id: string
  author_name: string | null
  author_username: string | null
  value: string
  tag_color: string | null
  price: number
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}
