import type { Metadata } from 'next'
import { SUPABASE_URL } from '@/lib/constants'
import { getSiteTitle } from '@/lib/navigation'
import Sidebar from '@/components/Sidebar'
import FilePad from '@/components/FilePad'
import AuthGate from '@/components/AuthGate'
import { NavigationHistory } from '@/components/NavigationHistory'
import ImageModal from '@/components/ImageModal'
import { EmojiDialogHost } from '@/components/EmojiDialogHost'
import ToastProvider from '@/components/ToastProvider'
import { UserColorProvider } from '@/lib/user-colors'
import ExternalLinkHandler from '@/components/ExternalLinkHandler'
import { config } from '@fortawesome/fontawesome-svg-core'
import '@fortawesome/fontawesome-svg-core/styles.css'
// 阻止 FA 自动注入 CSS（Next.js 已手动导入）
config.autoAddCss = false
import '@/styles/globals.css'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: getSiteTitle(),
    description: '上中二旦社区 - 班级内部知识库',
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {

  return (
    <html lang="zh-CN" data-scroll-behavior="smooth">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {SUPABASE_URL && <link rel="preconnect" href={SUPABASE_URL} />}
        {SUPABASE_URL && <link rel="dns-prefetch" href={SUPABASE_URL} />}
      </head>
      <body>
        <ToastProvider>
          <ExternalLinkHandler>
          <Sidebar />
          <UserColorProvider>
            <FilePad />
          </UserColorProvider>

          <ImageModal />
          <EmojiDialogHost />

          <AuthGate>
          <NavigationHistory />
          <div
            className="content-area"
            style={{
              marginLeft: 'calc(var(--sidebar-width) + var(--filepad-width, 0px))',
              minHeight: '100vh',
            }}
          >
            {children}
          </div>
        </AuthGate>
          </ExternalLinkHandler>
          </ToastProvider>
      </body>
    </html>
  )
}
