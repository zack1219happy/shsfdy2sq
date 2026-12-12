'use client'

import { createPortal } from 'react-dom'
import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { UserName } from './UserName'

/** Markdown UUID 提及节点桥接到共享 UserName 组件。 */
export function useMentionHydration(
  containerRef: RefObject<HTMLElement | null>,
  contentKey: string,
): ReactNode {
  const [nodes, setNodes] = useState<HTMLElement[]>([])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) {
      setNodes([])
      return
    }

    const targets: HTMLElement[] = []
    for (const wrapper of Array.from(container.querySelectorAll<HTMLElement>('.md-mention'))) {
      const id = wrapper.dataset.mentionId
      if (!id) continue
      wrapper.replaceChildren()
      targets.push(wrapper)
    }
    setNodes(targets)
  }, [containerRef, contentKey])

  return nodes.map((node, index) => {
    const id = node.dataset.mentionId
    if (!id) return null
    return createPortal(
      <>
        <span aria-hidden="true">@</span>
        <UserName username={id} userId={id} link={!node.closest('a')} />
      </>,
      node,
      `${contentKey}-${index}-${id}`,
    )
  })
}
