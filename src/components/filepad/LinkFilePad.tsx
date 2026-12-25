import Link from 'next/link'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import styles from '@/styles/filepad.module.css'

export type FilePadLink = { href: string; icon: IconDefinition; label: string }

export default function LinkFilePad({ title, icon, links }: { title: string; icon: IconDefinition; links: readonly FilePadLink[] }) {
  return <>
    <div className={styles.titleRow}>
      <FontAwesomeIcon icon={icon} className={styles.titleIcon} />
      <span className={styles.titleText}>{title}</span>
    </div>
    <div className={styles.treeContainer}>
      {links.map(link => <Link key={link.href} href={link.href} className={styles.treePage}>
        <span className={styles.chevronSlot} />
        <FontAwesomeIcon icon={link.icon} className={styles.treeIcon} />
        <span className={styles.treeLabel}>{link.label}</span>
      </Link>)}
    </div>
  </>
}
