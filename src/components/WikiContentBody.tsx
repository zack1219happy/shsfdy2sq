'use client'

import { useMemo, useRef, useEffect, useLayoutEffect, useState } from 'react'
import DOMPurify from 'dompurify'
import {
    addBasePathToInternalLinks,
} from '@/lib/markdown-core'
import { enhancePersonLinks, replaceWikiLinks } from '@/lib/wiki-links'
import type { renderMarkdownWithRegistry as MarkdownRenderer } from '@/lib/markdown'
import { titleSlugMap as defaultTitleSlugMap } from '@/data/person-registry'
import { usePersonRegistry } from '@/lib/person-registry-source'
import { useWikiLinkSource } from '@/lib/wiki-link-source'
import { BASE_PATH } from '@/lib/constants'
import { fetchPageAssets } from '@/lib/wiki-api'
import { useCodeCopy } from '@/lib/useCodeCopy'
import { useMentionHydration } from '@/components/MentionHydrator'
import { useEmojiLibrary, useContentContextVersion } from '@/lib/emoji/use-emoji-context'
import { useEmojiContextMenu } from '@/lib/emoji/use-emoji-context-menu'
import dynamic from 'next/dynamic'
import type { Heading } from '@/lib/markdown-core'
const SandboxBox = dynamic(() => import('./SandboxBox'), { ssr: false, loading: () => <p role="status">加载沙盒…</p> })
import { createSandboxPlaceholderPattern } from '@/lib/md-plugins/sandbox-block'
import { hydrateFileLinks } from '@/lib/file-links'

export interface WikiContentProps {
    /** 原始内容（markdown 或 HTML） */
    content: string
    /** 内容格式，默认自动检测：含 <tag 的视为 HTML，否则按 markdown */
    format?: 'markdown' | 'html'
    className?: string
    /** 标题 → slug 映射，用于客户端渲染 [[Wiki 链接]]。不传则使用自动生成的映射 */
    titleSlugMap?: Record<string, string>
    /** 页面 slug，用于从 DB 加载 _assets/ 图片 base64 */
    slug?: string
    /** 仅允许隔离沙箱执行 JS；正文始终净化。 */
    noSanitize?: boolean
    sandboxScope?: string
    /**
     * 表情身份：谁的正文就传谁的 user id。
     * 不传（wiki 页面等无主内容）则不解析表情语法。
     */
    contextUserId?: string | null
    onHeadings?: (headings: Heading[]) => void
}

/** 分割后的内容片段 */
interface HtmlSegment { type: 'html'; id: string; content: string }
interface SandboxSegment { type: 'sandbox'; id: string; payload: string }
type Segment = HtmlSegment | SandboxSegment

/**
 * 通用内容渲染组件
 *
 * 统一经由 render-client 渲染：
 * - Markdown → HTML（markdown-it + highlight.js + KaTeX）
 * - 后处理 [[Wiki 链接]]
 * - _assets/ 图片替换为 DB 中的 base64 data URL
 * - DOMPurify 净化
 * - 代码块复制按钮
 * - ```sandbox 块：安全模式→代码块，JS 模式→<iframe srcdoc>（组件级隔离，不参与 innerHTML）
 */
export default function WikiContentBody({ content, format = 'markdown', className, titleSlugMap: propMap, slug, noSanitize, sandboxScope, contextUserId, onHeadings, renderMarkdownWithRegistry }: WikiContentProps & { renderMarkdownWithRegistry: typeof MarkdownRenderer }) {
    const ref = useRef<HTMLDivElement>(null)
    // 表情库 / 用户名白名单就绪后重渲染
    const ctxVersion = useContentContextVersion()
    useEmojiLibrary(contextUserId)
    const emojiMenu = useEmojiContextMenu(ref)
    const basePath = BASE_PATH
    const [assetMap, setAssetMap] = useState<Map<string, string> | null>(null)

    // slug 变为空时重置 assetMap（渲染期调整，替代 effect 内同步 setState）
    const [prevSlug, setPrevSlug] = useState(slug)
    if (prevSlug !== slug) {
        setPrevSlug(slug)
        setAssetMap(null)
    }

    const needsPageAssets = content.includes('_assets/')

    // 从 DB 加载当前页面的图片 base64（向上遍历父 slug）
    useEffect(() => {
        if (!slug || !needsPageAssets) return
        let cancelled = false
        const segments = slug.split('/')
        ;(async () => {
            const merged = new Map<string, string>()
            for (let i = segments.length; i > 0; i--) {
                const candidate = segments.slice(0, i).join('/')
                try {
                    const assets = await fetchPageAssets(candidate)
                    for (const [k, v] of assets) { if (!merged.has(k)) merged.set(k, v) }
                } catch { /* 跳过 */ }
            }
            if (!cancelled) setAssetMap(merged.size > 0 ? merged : null)
        })()
        return () => { cancelled = true }
    }, [slug, needsPageAssets])

    // 运行时刷新：数据库里新增的页面也能立刻被 [[...]] 解析到
    const liveTitleSlugMap = useWikiLinkSource(defaultTitleSlugMap)
    // 运行时刷新：注册表里新增/改名的人名引用不用重新构建
    const liveRegistry = usePersonRegistry()

    // 优先使用传入的映射，否则使用自动生成的默认映射
    const effectiveMap = propMap ?? liveTitleSlugMap

    // 完整 HTML（不含 sandbox 替换），用于 details 状态追踪依赖
    const html = useMemo(() => {
        const shouldSanitize = true
        const rawHtml =
            format === 'markdown' || (format !== 'html' && !looksLikeHtml(content))
                ? renderMarkdownWithRegistry(content, liveRegistry, { highlight: true, texmath: true, anchor: true, emojiContextUserId: contextUserId ?? null }, shouldSanitize)
                : (typeof window !== 'undefined' && shouldSanitize ? DOMPurify.sanitize(content) : content)

        // 替换 Wiki 链接
        const withLinks = addBasePathToInternalLinks(
            enhancePersonLinks(replaceWikiLinks(rawHtml, effectiveMap, basePath), effectiveMap, basePath),
            basePath,
        )
        // 替换 _assets/ 图片为 DB base64 data URL
        const withAssets = replaceAssetSrcs(withLinks, assetMap)
        return withAssets
    // ctxVersion：表情库或用户名白名单到位后需要重渲染
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [content, format, effectiveMap, basePath, assetMap, noSanitize, contextUserId, ctxVersion, liveRegistry, renderMarkdownWithRegistry])

    // 分割 HTML，将 .js-sandbox 占位分离为独立片段
    const segments: Segment[] = useMemo(() => {
        if (noSanitize && sandboxScope) {
            const legacy = renderMarkdownWithRegistry(content, liveRegistry, { highlight: true, texmath: true, anchor: true, emojiContextUserId: contextUserId ?? null }, false)
            // Older articles could run raw HTML outside a sandbox fence. Keep them
            // working by isolating the whole rendered document, never the host.
            if (/<script\b|\son[a-z]+\s*=|<iframe\b/i.test(legacy)) {
                return [{type:'sandbox',id:'legacy',payload:legacy}]
            }
        }
        return splitHtml(html)
    }, [html,noSanitize,sandboxScope,content,liveRegistry,contextUserId,renderMarkdownWithRegistry])

    useEffect(() => {
        const root = ref.current
        if (!root) return
        void hydrateFileLinks(root)
    }, [html])

    // The actual DOM is authoritative for TOC anchors, including person links,
    // headings with formatted text and the renderer's duplicate-id handling.
    useEffect(() => {
        if (!onHeadings || !ref.current) return
        onHeadings(Array.from(ref.current.querySelectorAll<HTMLElement>('h2[id],h3[id]'), node => ({
            id: node.id, text: node.textContent?.trim() ?? '', level: Number(node.tagName.slice(1)),
        })))
    }, [html, onHeadings])

    // ---- callout details open state persistence ----
    const detailsStateRef = useRef<Record<string, boolean>>({})
    const prevContentRef = useRef(content)

    useEffect(() => {
        const el = ref.current
        if (!el) return
        const handler = (e: Event) => {
            const details = e.target as HTMLDetailsElement
            if (!details.classList.contains('callout')) return
            const all = el.querySelectorAll<HTMLDetailsElement>('details.callout')
            for (let i = 0; i < all.length; i++) {
                if (all[i] === details) {
                    detailsStateRef.current[String(i)] = details.open
                    return
                }
            }
        }
        el.addEventListener('toggle', handler, true)
        return () => el.removeEventListener('toggle', handler, true)
    }, [html])

    useLayoutEffect(() => {
        // content 变化时重置保存的 open 状态（移入 effect，避免渲染期访问 ref）
        if (prevContentRef.current !== content) {
            detailsStateRef.current = {}
            prevContentRef.current = content
        }
        const el = ref.current
        if (!el) return
        const all = el.querySelectorAll<HTMLDetailsElement>('details.callout')
        for (let i = 0; i < all.length; i++) {
            const saved = detailsStateRef.current[String(i)]
            if (saved !== undefined && all[i].open !== saved) {
                all[i].open = saved
            }
        }
    })

    // 代码块复制按钮
    useCodeCopy(ref)
    const mentionPortals = useMentionHydration(ref, html)

    return (
        <>
            <div ref={ref} className={className}>
                {segments.map((seg) =>
                    seg.type === 'sandbox'
                        ? <SandboxBox key={seg.id} content={seg.payload} noSanitize={!!noSanitize} scope={sandboxScope ? sandboxScope+':'+seg.id.split(':')[0] : undefined} />
                        : <div key={seg.id} dangerouslySetInnerHTML={{ __html: seg.content }} />
                )}
            </div>
            {emojiMenu}
            {mentionPortals}
        </>
    )
}

/** 粗略判断一段文本是不是 HTML（含闭合标签） */
function looksLikeHtml(text: string): boolean {
    return /<[a-z][\s\S]*>[\s\S]*<\/[a-z]+>/i.test(text)
}

/** 将 HTML 中 <img src="_assets/xxx.webp"> 替换为 DB base64 data URL */
function replaceAssetSrcs(html: string, assetMap: Map<string, string> | null): string {
    if (!assetMap || assetMap.size === 0) return html
    return html.replace(
        /<img\s+([^>]*?)src="([^"]+)"([^>]*)>/gi,
        (match, before, src, after) => {
            if (!src.includes('_assets/') || src.startsWith('http') || src.startsWith('data:')) return match
            const rawFilename = src.split('/').pop()
            if (!rawFilename) return match
            const filename = decodeURIComponent(rawFilename)
            const dataUrl = assetMap.get(filename)
            if (!dataUrl) return match
            return `<img ${before}src="${dataUrl}"${after}>`
        },
    )
}

/**
 * 将 markdown-it 渲染后的 HTML 按 .js-sandbox 占位分割。
 * 分隔出的 sandbox 片段将单独由 SandboxBox 组件渲染（组件级隔离）。
 */
function splitHtml(html: string): Segment[] {
    const parts: Segment[] = []
    const SANDBOX_RE = createSandboxPlaceholderPattern()
    let lastIndex = 0
    let match: RegExpExecArray | null

    while ((match = SANDBOX_RE.exec(html)) !== null) {
        // 匹配位置之前的普通 HTML
        if (match.index > lastIndex) {
            parts.push({
                type: 'html',
                id: `h-${parts.length}`,
                content: html.slice(lastIndex, match.index),
            })
        }
        // sandbox 片段
        parts.push({
            type: 'sandbox',
            id: `sb-${parts.length}:${match[1]}`,
            payload: (()=>{try{return decodeURIComponent(match[1])}catch{return match[1]}})(),
        })
        lastIndex = match.index + match[0].length
    }

    // 尾部剩余 HTML
    if (lastIndex < html.length) {
        parts.push({
            type: 'html',
            id: `h-${parts.length}`,
            content: html.slice(lastIndex),
        })
    }

    return parts
}
