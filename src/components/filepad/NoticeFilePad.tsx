'use client'

import { faBell, faInbox, faReply, faBullhorn } from '@fortawesome/free-solid-svg-icons'
import LinkFilePad from './LinkFilePad'

const links = [
  { href: '/notice', icon: faInbox, label: '全部' },
  { href: '/notice?type=comment_reply', icon: faReply, label: '评论回复' },
  { href: '/notice?type=forum_reply', icon: faReply, label: '论坛回复' },
  { href: '/notice?type=bounty_award', icon: faBell, label: '悬赏奖励' },
  { href: '/notice?type=forum_own_post', icon: faBullhorn, label: '帖子动态' },
]

export default function NoticeFilePad() {
  return <LinkFilePad title="通知" icon={faBell} links={links} />
}
