/** Copy plain text, including on HTTP desktop/Tailnet pages without Clipboard API. */
export async function copyText(text: string): Promise<void> {
  if (typeof navigator.clipboard?.writeText === 'function') {
    try { await navigator.clipboard.writeText(text); return } catch { /* Try native selection fallback. */ }
  }
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const selection = document.getSelection()
  const ranges = selection ? Array.from({length: selection.rangeCount}, (_,i) => selection.getRangeAt(i).cloneRange()) : []
  const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null
  const start = field?.selectionStart, end = field?.selectionEnd, direction = field?.selectionDirection
  const input = document.createElement('textarea')
  input.value = text
  input.readOnly = true
  input.tabIndex = -1
  Object.assign(input.style,{position:'fixed',left:'0',top:'0',opacity:'0',width:'1px',height:'1px',pointerEvents:'none',fontSize:'16px'})
  const host = active?.closest('dialog[open]') ?? document.body
  host.append(input)
  try {
    input.focus({preventScroll:true})
    input.select()
    if (!document.execCommand('copy')) throw new Error('复制失败')
  } finally {
    input.remove()
    if (active?.isConnected) active.focus({preventScroll:true})
    if (field?.isConnected && start != null && end != null) field.setSelectionRange(start,end,direction??undefined)
    else if(selection && ranges.length) {
      selection.removeAllRanges()
      for(const range of ranges) selection.addRange(range)
    }
  }
}
