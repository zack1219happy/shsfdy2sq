'use client'

import { useSyncExternalStore } from 'react'
import { offlineBridge } from '@/lib/offline'
import { faUser, faHome, faCoins, faGift, faPalette, faLaughBeam, faCog, faDownload } from '@fortawesome/free-solid-svg-icons'
import LinkFilePad from './LinkFilePad'

const subscribeDesktop = () => () => {}
export default function UserFilePad() {
  const desktop = useSyncExternalStore(subscribeDesktop, () => !!offlineBridge(), () => false)
  return <LinkFilePad title="用户" icon={faUser} links={[
    {href:'/user/mypage',icon:faHome,label:'用户主页'},
    {href:'/user/points',icon:faCoins,label:'积分明细'},
    {href:'/user/shop',icon:faGift,label:'积分商城'},
    {href:'/user/appearance',icon:faPalette,label:'名称装扮'},
    {href:'/user/emoji',icon:faLaughBeam,label:'表情包管理'},
    ...(desktop ? [{href:'/user/offline',icon:faDownload,label:'离线同步'}] : []),
    {href:'/user',icon:faCog,label:'账号设置'},
  ]} />
}
