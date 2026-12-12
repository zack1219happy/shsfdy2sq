'use client'
import { useEffect, useState } from 'react'
import AttributeBox from './AttributeBox'
import { getMarkdownEngine, loadMarkdownEngine, type MarkdownEngine } from '@/lib/markdown-engine'
import { getMarkdownFeatures } from '@/lib/markdown-loading'

export default function WikiAttributes({frontmatter}: {frontmatter: Record<string, unknown>}) {
  const attributes = frontmatter.attributes
  if (!attributes || typeof attributes !== 'object' || !Object.keys(attributes).length) return null
  return <AttributeContent frontmatter={frontmatter} />
}
function AttributeContent({frontmatter}: {frontmatter: Record<string, unknown>}) {
  const features = getMarkdownFeatures(JSON.stringify(frontmatter.attributes))
  const [loaded,setLoaded] = useState<{features:number; engine:MarkdownEngine} | null>(null)
  const [failed,setFailed] = useState<number|null>(null)
  const [attempt,setAttempt] = useState(0)
  const engine = loaded && (loaded.features & features) === features ? loaded.engine : getMarkdownEngine(features)
  useEffect(()=>{
    if(engine)return
    let active=true
    void loadMarkdownEngine(features).then(value=>{if(active)setLoaded({features,engine:value})},()=>{if(active)setFailed(features)})
    return ()=>{active=false}
  },[engine,features,attempt])
  if(engine)return <AttributeBox attributes={engine.renderAttributesFromFrontmatter(frontmatter)} />
  return failed===features?<p role="alert">属性加载失败 <button type="button" onClick={()=>{setFailed(null);setAttempt(n=>n+1)}}>重试</button></p>:<p role="status">属性加载中…</p>
}
