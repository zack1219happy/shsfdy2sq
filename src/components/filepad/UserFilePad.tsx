'use client'

import { useSyncExternalStore } from 'react'
import { offlineBridge } from '@/lib/offline'
import Link from 'next/link'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faUser, faHome, faCoins, faGift, faPalette, faLaughBeam, faCog, faDownload } from '@fortawesome/free-solid-svg-icons'
import styles from '@/styles/filepad.module.css'

const subscribeDesktop = () => () => {}
export default function UserFilePad() {
  const desktop = useSyncExternalStore(subscribeDesktop, () => !!offlineBridge(), () => false)
  return (
    <>
      <div className={styles.titleRow}>
        <FontAwesomeIcon icon={faUser} className={styles.titleIcon} />
        <span className={styles.titleText}>用户</span>
      </div>
      <div className={styles.treeContainer}>
        <Link href="/user/mypage" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faHome} className={styles.treeIcon} />
          <span className={styles.treeLabel}>用户主页</span>
        </Link>
        <Link href="/user/points" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faCoins} className={styles.treeIcon} />
          <span className={styles.treeLabel}>积分明细</span>
        </Link>
        <Link href="/user/shop" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faGift} className={styles.treeIcon} />
          <span className={styles.treeLabel}>积分商城</span>
        </Link>
        <Link href="/user/appearance" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faPalette} className={styles.treeIcon} />
          <span className={styles.treeLabel}>名称装扮</span>
        </Link>
        <Link href="/user/emoji" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faLaughBeam} className={styles.treeIcon} />
          <span className={styles.treeLabel}>表情包管理</span>
        </Link>
        {desktop && <Link href="/user/offline" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faDownload} className={styles.treeIcon} />
          <span className={styles.treeLabel}>离线同步</span>
        </Link>}
        <Link href="/user" className={styles.treePage}>
          <span className={styles.chevronSlot} />
          <FontAwesomeIcon icon={faCog} className={styles.treeIcon} />
          <span className={styles.treeLabel}>账号设置</span>
        </Link>
      </div>
    </>
  )
}
