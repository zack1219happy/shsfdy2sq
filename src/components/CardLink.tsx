import Link from 'next/link'
import type {ReactNode} from 'react'
import {renderMarkdown} from '@/lib/markdown'

/** A title link stretches to the card boundary. Interactive siblings remain above it.
 * Titles are display text; strip nested links from their rendered HTML (body links
 * remain intact in the detail view). */
export function CardLink({href,title,children}:{href:string;title?:string;children?:ReactNode}){
  return <Link href={href} prefetch={false} data-card-link="">
    {title!==undefined?<span dangerouslySetInnerHTML={{__html:renderMarkdown(title).replace(/<\/?a(?:\s[^>]*|\s*)>/gi,'')}}/>:children}
  </Link>
}
