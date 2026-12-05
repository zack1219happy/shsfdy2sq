'use client'

import dynamic from 'next/dynamic'
import { SESSION_KEY } from '@/lib/auth'

// Authentication is handled by AuthGate. Do not load the full Markdown/feed
// runtime for users who are still on the login screen.
const HomeFeedPage = dynamic(() => import('@/components/HomeFeedPage'), {
  ssr: false,
  loading: () => <p className="home-loading" role="status">加载社区动态…</p>,
})

// For returning users, download the lightweight feed shell in parallel with
// session verification. No private data is requested before AuthGate opens.
if (typeof window !== 'undefined') {
  try {
    if (window.localStorage.getItem(SESSION_KEY)) void import('@/components/HomeFeedPage').catch(() => {})
  } catch { /* Storage unavailable: normal dynamic loading still works. */ }
}

export default function HomePage() {
  return <HomeFeedPage />
}
