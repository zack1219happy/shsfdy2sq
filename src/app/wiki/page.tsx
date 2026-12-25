'use client'

import CommunityLoading from '@/components/CommunityLoading'
import { useState } from 'react'
import { useDbPage } from '@/hooks/useDbPage'
import { renderInlineTitle } from '@/lib/markdown-lite'
import type { Heading } from '@/lib/markdown'
import Breadcrumb from '@/components/Breadcrumb'
import WikiAttributes from '@/components/WikiAttributes'
import TableOfContents from '@/components/TableOfContents'
import CommentSection from '@/components/CommentSection'
import WikiEditPanel from '@/components/WikiEditPanel'
import WikiContent from '@/components/WikiContent'
import type { NavNode } from '@/lib/navigation'

const homeCrumb: NavNode[] = [{ id: 'home', title: '首页', type: 'page', pathKey: '' }]

export default function WikiHomePage() {
    const { page, loading } = useDbPage('wiki', 'home')

    const content = page?.content ?? ''
    const title = page?.title ?? '首页'

    const [headings, setHeadings] = useState<Heading[]>([])

    return (
        <div className="page-content" style={{ display: 'flex', gap: '24px' }}>
            <article
                style={{
                    maxWidth: '800px',
                    margin: '0 auto',
                    padding: '76px 24px 60px',
                    flex: 1,
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '32px 0 16px',
                    }}
                >
                    <h2
                        style={{
                            fontSize: '1.8rem',
                            fontWeight: 600,
                            color: 'var(--color-text)',
                        }}
                        dangerouslySetInnerHTML={{ __html: renderInlineTitle(title) }}
                    />
                    <WikiEditPanel slug="home" />
                </div>

                <Breadcrumb crumbs={homeCrumb} baseHref="/wiki" />
                {loading && !page ? <CommunityLoading /> : <>
                    <WikiAttributes frontmatter={(page?.frontmatter ?? {}) as Record<string, unknown>} />
                    <WikiContent content={content} className="wiki-body" slug="home" onHeadings={setHeadings} />
                </>}

                <CommentSection source="wiki" targetId="home" />
            </article>

            <TableOfContents headings={headings} />
        </div>
    )
}
