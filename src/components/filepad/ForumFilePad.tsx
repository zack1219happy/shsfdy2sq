'use client'

import { faComments, faPlus, faPen, faStar } from '@fortawesome/free-solid-svg-icons'
import LinkFilePad from './LinkFilePad'

const links = [
  { href: '/forum', icon: faComments, label: '论坛主页' },
  { href: '/forum?my=1', icon: faPen, label: '我的帖子' },
  { href: '/forum?liked=1', icon: faStar, label: '我赞的' },
  { href: '/forum/new', icon: faPlus, label: '发新帖' },
  { href: '/forum/new?bounty=1', icon: faPlus, label: '发悬赏' },
]

export default function ForumFilePad() {
  return <LinkFilePad title="讨论区" icon={faComments} links={links} />
}
