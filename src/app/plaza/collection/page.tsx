'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import FaIcon from '@/components/FaIcon'
import { fetchPlazaCollection } from '@/lib/api/plaza'
import { plazaArticleHref } from '@/lib/plaza-routes'
import PlazaArticleCard from '@/components/PlazaArticleCard'
import Link from 'next/link'
import { renderMarkdown } from '@/lib/markdown'
import type { PlazaArticleListResult, PlazaCollectionDetail } from '@/types/plaza'
import { UserName } from '@/components/UserName'
import styles from '@/styles/forum.module.css'
import detailStyles from '@/styles/post-detail.module.css'

export default function PlazaCollectionPage() {
  const searchParams = useSearchParams()
  const authorId = searchParams.get('author_id') || ''
  const prefix = searchParams.get('prefix') || ''
  const hasIdentifier = Boolean(authorId && prefix)
  const [collection, setCollection] = useState<PlazaCollectionDetail | null>(null)
  const [loading, setLoading] = useState(hasIdentifier)
  const [error, setError] = useState<string | null>(hasIdentifier ? null : '缺少集锦标识')

  useEffect(() => {
    if (!hasIdentifier) return

    let cancelled = false
    fetchPlazaCollection(authorId, prefix)
      .then((data) => { if (!cancelled) setCollection(data) })
      .catch((e: Error) => { if (!cancelled) setError(e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })

    return () => { cancelled = true }
  }, [authorId, prefix, hasIdentifier])

  const articleHref = (article: PlazaArticleListResult) => plazaArticleHref(article.slug,{authorId,prefix})

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h2><FaIcon name="newspaper" /> 集锦{collection ? `：${collection.collection_title}` : ''}</h2>
        <Link className={detailStyles.backBtnIcon} href="/plaza" title="返回" aria-label="返回">
          <FaIcon name="chevron-left" />
        </Link>
      </div>

      {loading && <CommunityLoading />}
      {error && <p className={styles.error}>❌ {error}</p>}

      {!loading && !error && collection && (
        <>
          <div className={styles.collectionIntro}>
            <div className={styles.collectionIntroTitle}>
              <span className={styles.collectionBadge}>集锦</span>
              <span dangerouslySetInnerHTML={{ __html: renderMarkdown(collection.collection_title) }} />
            </div>
            <div className={styles.postMeta}>
              <UserName
                username={collection.author_username}
                userId={collection.author_id}
                className={styles.postAuthor}
              />
              <span>{collection.article_count} 篇文章</span>
            </div>
          </div>

          <div className={styles.list}>
            {collection.articles.map((article) => (
              <PlazaArticleCard inCollection
                key={article.id}
                article={article}
                href={articleHref(article)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
