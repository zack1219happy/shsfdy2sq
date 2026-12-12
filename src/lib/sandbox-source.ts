import MarkdownIt from 'markdown-it'

export interface SandboxSourceBlock {
  from: number
  to: number
  line: number
  source: string
  indent: string
  marker: string
}

const parser = new MarkdownIt({html:true})

/** Only complete, standalone sandbox fences. Never match a fence embedded in another code block. */
export function listSandboxSources(doc: string): SandboxSourceBlock[] {
  const lines = doc.split('\n')
  const starts = [0]
  for (const line of lines) starts.push(starts[starts.length-1]+line.length+1)
  const result: SandboxSourceBlock[] = []
  for (const token of parser.parse(doc, {})) {
    if (token.type !== 'fence' || token.level !== 0 || token.info.trim().toLowerCase() !== 'sandbox' || !token.map) continue
    const [first,end] = token.map
    const opening = /^( {0,3})(`{3,}|~{3,})[ \t]*sandbox[ \t]*\r?$/i.exec(lines[first] ?? '')
    if (!opening || end <= first+1) continue
    const closing = /^( {0,3})(`{3,}|~{3,})[ \t]*\r?$/.exec(lines[end-1] ?? '')
    if (!closing || closing[2][0] !== opening[2][0] || closing[2].length < opening[2].length) continue
    result.push({from:starts[first],to:starts[end-1]+lines[end-1].length,line:first+1,source:token.content,indent:opening[1],marker:opening[2]})
  }
  return result
}

/** Grow the fence if replacement contains a potential delimiter, keeping the rest of the document intact. */
export function sandboxReplacement(block: SandboxSourceBlock, code: string): string {
  const normalized = code.replace(/\r\n?/g,'\n')
  const markerChar = block.marker[0]
  let length = block.marker.length
  for (const line of normalized.split('\n')) {
    const match = /^( {0,3})(`+|~+)[ \t]*$/.exec(line)
    if (match?.[2][0] === markerChar) length = Math.max(length,match[2].length+1)
  }
  const marker = markerChar.repeat(length)
  const body = normalized.endsWith('\n') ? normalized.slice(0,-1) : normalized
  return block.indent+marker+'sandbox\n'+(body ? body.split('\n').map(line=>block.indent+line).join('\n')+'\n' : '')+block.indent+marker
}
