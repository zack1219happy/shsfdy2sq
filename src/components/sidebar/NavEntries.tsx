'use client'

import Link from 'next/link'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faComments,
  faBook,
  faUser,
  faBell,
  faScaleBalanced,
  faEnvelope,
  faNewspaper,
  faCoins,
} from '@fortawesome/free-solid-svg-icons'
import { useUnreadCounts } from '@/lib/unread-store'
import styles from '@/styles/sidebar.module.css'

const entries = [
  { href: '/wiki', icon: faBook, label: 'Wiki' },
  { href: '/forum', icon: faComments, label: '讨论' },
  { href: '/plaza', icon: faNewspaper, label: '文章' },
  { href: '/dm', icon: faEnvelope, label: '私信' },
  { href: '/notice', icon: faBell, label: '通知' },
  { href: '/user', icon: faUser, label: '用户' },
  { href: '/wishes', icon: faCoins, label: '许愿' },
  { href: '/agreement', icon: faScaleBalanced, label: '协议' },
]

export default function HomeNav() {
  const {dm:dmUnread,notice} = useUnreadCounts()
  const notifUnread = notice ?? 0

  // 导航入口
  return (
    <>
      {entries.map((e) => (
        <Link prefetch={false}
          key={e.href}
          href={e.href}
          className={styles.navItem}
        >
          <span className={styles.navIcon}>
            <FontAwesomeIcon icon={e.icon} />
            {e.href === '/dm' && dmUnread > 0 && (
              <span className={styles.navBadge}>{dmUnread > 99 ? '99+' : dmUnread}</span>
            )}
            {e.href === '/notice' && notifUnread > 0 && (
              <span className={styles.navBadge}>{notifUnread > 99 ? '99+' : notifUnread}</span>
            )}
          </span>
          <span className={styles.navLabel}>{e.label}</span>
        </Link>
      ))}
    </>
  )
}
