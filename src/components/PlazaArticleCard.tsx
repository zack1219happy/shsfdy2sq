'use client'

import CommunityTime from '@/components/CommunityTime'
import { CardLink } from '@/components/CardLink'
import { UserName } from '@/components/UserName'
import { getSession } from '@/lib/auth'
import { isAdminRole } from '@/lib/permissions'
import type { PlazaArticleListResult } from '@/types/plaza'
import styles from '@/styles/forum.module.css'

export default function PlazaArticleCard({ article, href, inCollection = false }: { article: PlazaArticleListResult; href: string; inCollection?: boolean }) {
  const score = (article.like_count ?? 0) - (article.downvote_count ?? 0)
  const session = getSession()
  const isAdmin = session && isAdminRole(session.role)

  return (
    <div
      className={styles.postCard}
      data-plaza-collection-article={inCollection ? "true" : undefined}
      data-plaza-result-type={inCollection ? undefined : "article"}
      data-link-card=""
    >
      <div className={styles.postTitle}>
        <CardLink href={href} title={article.title} />
        {isAdmin && article.is_awarded && (
          <span style={{ position: 'absolute', top: 0, right: 0, fontSize: '0.72rem', opacity: 0.45, lineHeight: 1 }}>
            🏅
          </span>
        )}
      </div>
      <div className={styles.postMeta}>
        <UserName username={article.author_username} userId={article.author_id} className={styles.postAuthor} />
        <span>{inCollection && "发布于 "}<CommunityTime value={article.created_at}/></span>
        {inCollection && article.updated_at !== article.created_at && <span>更新于 <CommunityTime value={article.updated_at}/></span>}
        {!article.is_public && <span style={{ color: '#b35a00', fontSize: '0.78rem' }}>🔒 私密</span>}
        <div className={styles.postStats}>
          <span className={`${styles.statBadge} ${score > 0 ? styles.statBadgeUpvoted : ''}`}>
            {score > 0 ? '+' + score : score}
          </span>
        </div>
      </div>
    </div>
  )
}
