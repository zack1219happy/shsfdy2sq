/* ============================================
   MarkdownEditor — 主编辑器组件
   ============================================ */

'use client'

import { useState, useCallback, useRef, useMemo, useEffect, useImperativeHandle } from 'react'
import { useCodeMirror, CodeMirror } from './useCodeMirror'
import { usePreview } from './usePreview'
import { useToolbar } from './useToolbar'
import { useDialog } from './useDialog'
import Toolbar from './Toolbar'
import Dialog from './Dialog'
import { DEFAULT_CONFIG } from './config'
import { findLineInPreview } from './scrollSync'
import { useCodeCopy } from '@/lib/useCodeCopy'
import { useMentionHydration } from '@/components/MentionHydrator'
import { useEmojiContextMenu } from '@/lib/emoji/use-emoji-context-menu'
import { getSession } from '@/lib/auth'
import { isolateHistory } from '@codemirror/commands'
import { Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { showErrorToast, showInfoToast, showSuccessToast, showWarningToast } from '@/lib/toast'
import { useEmojiLibrary } from '@/lib/emoji/use-emoji-context'
import styles from '@/styles/markdown-editor.module.css'
import type { EditorProps, MarkdownEditorConfig, ToggleState, DialogRequest } from './types'

export default function Editor({
  value,
  onChange,
  autoFocus,
  config,
  className,
  titleSlugMap,
  assetsMap,
  onSubmit,
  submitRef,
  noSanitizePreview,
  previewClassName,
  contextUserId,
}: EditorProps) {
  // 1. Config
  const merged: MarkdownEditorConfig = useMemo(
    () => ({ ...DEFAULT_CONFIG, ...config }),
    [config],
  )

  // 2. Toggle state
  const [toggleState, setToggleState] = useState<ToggleState>({
    fullScreen: merged.fullScreen ?? false,
    previewHidden: !(merged.preview ?? true),
    editorHidden: false,
    scrollSyncEnabled: merged.scrollSync ?? true,
  })
  const toggleRef = useRef(toggleState)

  // 保持 ref 指向最新 toggleState（scroll 事件处理器读取时拿到当前值）
  useEffect(() => {
    toggleRef.current = toggleState
  })

  // 防反馈循环：当一个方向正在同步时，另一个方向跳过
  const syncingRef = useRef(false)

  // 表情身份：默认就是「正在写内容的自己」
  const editorUserId = contextUserId === undefined ? (getSession()?.userId ?? null) : contextUserId
  // 编辑自己的内容时预热表情库，预览里立刻能看到表情图
  useEmojiLibrary(editorUserId && editorUserId === getSession()?.userId ? editorUserId : null)

  // 3. Dialog
  const { dialog, openDialog, closeDialog } = useDialog()
  const dialogFnRef = useRef<((data: Record<string, string>) => string) | null>(null)

  // Accept the actual document, not a potentially stale React value. Clear it
  // in the same event as submission; @uiw defers external prop updates while typing.
  const submitDocument = useCallback((view: EditorView) => {
    if (view.composing) return
    const text = view.state.doc.toString()
    if (!text.trim() || !onSubmit) return
    if (onSubmit(text) === true) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: '' },
        selection: { anchor: 0 },
        annotations: [Transaction.addToHistory.of(false), isolateHistory.of('full')],
      })
      view.focus()
    }
  }, [onSubmit])

  // 4. CodeMirror Hook
  const { viewRef, extensions, replaceSelection, scrollToLine, onCreateEditor } =
    useCodeMirror({
      completion: { disableEmoji: !editorUserId },
      value,
      onChange,
      onSubmit: onSubmit ? submitDocument : undefined,
      onEditorScroll:
        toggleState.scrollSyncEnabled && !toggleState.previewHidden
          ? (lineNumber: number) => {
              if (syncingRef.current) return
              const st = toggleRef.current
              if (!st.scrollSyncEnabled || st.previewHidden) return
              const pEl = previewRef.current
              if (!pEl) return
              const target = findLineInPreview(pEl, lineNumber)
              if (target) {
                syncingRef.current = true
                target.scrollIntoView({ block: 'start', behavior: 'instant' })
                // 保持锁 100ms 让所有级联滚动事件安定
                setTimeout(() => { syncingRef.current = false }, 100)
              }
            }
          : undefined,
    })

  useImperativeHandle(submitRef, () => ({
    submit: () => {
      const view = viewRef.current?.view
      if (view) submitDocument(view)
    },
  }), [submitDocument, viewRef])

  const handleOpenDialog = useCallback(
    (req: DialogRequest) => {
      dialogFnRef.current = req.fn
      openDialog(req)
    },
    [openDialog],
  )

  const handleFinishDialog = useCallback(
    (data: Record<string, string>) => {
      const fn = dialogFnRef.current
      dialogFnRef.current = null
      const result = fn?.(data)
      if (result) {
        const view = viewRef.current?.view
        if (view) {
          const { from, to } = view.state.selection.main
          view.dispatch({
            changes: { from, to, insert: result },
            selection: { anchor: from + result.length },
            scrollIntoView: true,
          })
          requestAnimationFrame(() => { if (view.dom.isConnected) view.focus() })
        }
      }
      closeDialog()
    },
    [closeDialog, viewRef],
  )

  const scrollToLineRef = useRef(scrollToLine)

  // 保持 ref 指向最新 scrollToLine（scroll 事件处理器读取时拿到当前值）
  useEffect(() => {
    scrollToLineRef.current = scrollToLine
  })

  // 5. Preview Hook
  const { previewRef, previewHtml } = usePreview({
    content: toggleState.previewHidden ? '' : value,
    onPreviewScroll: toggleState.scrollSyncEnabled
      ? (lineNumber: number) => {
          if (syncingRef.current) return
          const st = toggleRef.current
          if (!st.scrollSyncEnabled) return
          syncingRef.current = true
          scrollToLineRef.current(lineNumber)
          setTimeout(() => { syncingRef.current = false }, 100)
        }
      : undefined,
    titleSlugMap,
    assetsMap,
    noSanitize: noSanitizePreview,
    contextUserId: editorUserId,
  })
  useCodeCopy(previewRef)
  useEmojiContextMenu(previewRef)
  const mentionPortals = useMentionHydration(previewRef, previewHtml)

  // 6. Toolbar
  const { handleAction } = useToolbar({
    replaceSelection,
    toggleState,
    setToggleState,
    openDialog: handleOpenDialog,
  })

  const formatBusy = useRef(false)
  const openFormatter = useCallback(async () => {
    if(formatBusy.current)return
    const view = viewRef.current?.view
    if(!view)return
    const original = view.state.doc.toString()
    formatBusy.current=true
    try {
      const [{formatWikiMarkdown}, {loadPersonRegistry}, {default:FormatterPreview}] = await Promise.all([
        import('@/lib/wiki-formatter'), import('@/lib/person-registry-source'), import('./FormatterPreview'),
      ])
      const result = formatWikiMarkdown(original,await loadPersonRegistry())
      if(viewRef.current?.view!==view || view.state.doc.toString()!==original) {
        showWarningToast('正文已变化，请重新格式化')
        return
      }
      if(result.text===original && !result.ambiguous.length){showInfoToast('没有需要格式化的内容');view.focus();return}
      openDialog({
        type:'component',title:'自动格式化',fn:()=> '',
        render:({onClose})=><FormatterPreview original={original} result={result} onCancel={onClose} onApply={()=>{
          if(viewRef.current?.view!==view||view.state.doc.toString()!==original){
            showWarningToast('正文已变化，请重新格式化');onClose();return
          }
          if(result.text!==original){
            view.dispatch({
              changes:{from:0,to:view.state.doc.length,insert:result.text},
              annotations:[isolateHistory.of('full'),Transaction.userEvent.of('input.format')],
              scrollIntoView:true,
            })
            showSuccessToast('格式化完成')
          }
          onClose();requestAnimationFrame(() => { if (view.dom.isConnected) view.focus() })
        }}/>
      })
    }catch{showErrorToast('格式化失败，原文未修改')}
    finally{formatBusy.current=false}
  },[viewRef,openDialog])
  const openSandboxEditor = useCallback(async () => {
    const view = viewRef.current?.view
    if (!view) return
    const original = view.state.doc.toString()
    try {
      const [{listSandboxSources,sandboxReplacement},{default:SandboxSourceEditor}] = await Promise.all([
        import('@/lib/sandbox-source'),import('./SandboxSourceEditor'),
      ])
      if(viewRef.current?.view!==view || view.state.doc.toString()!==original) {
        showWarningToast('正文已变化，请重新打开 Sandbox 编辑器')
        return
      }
      const blocks=listSandboxSources(original)
      if(!blocks.length){showWarningToast('没有找到完整的独立 Sandbox 代码块');return}
      const cursor=view.state.selection.main.head
      const initialIndex=Math.max(0,blocks.findIndex(block=>cursor>=block.from&&cursor<=block.to))
      openDialog({
        type:'component',title:'编辑 Sandbox 源码',fn:()=>'',size:'wide',
        render:({onClose})=><SandboxSourceEditor blocks={blocks} initialIndex={initialIndex} onCancel={onClose} onApply={changes=>{
          if(viewRef.current?.view!==view || view.state.doc.toString()!==original) {
            showWarningToast('正文已变化，本次修改未应用，请先复制源码再重新打开')
            return
          }
          if(changes.length)view.dispatch({changes:changes.map(({block,code})=>({from:block.from,to:block.to,insert:sandboxReplacement(block,code)})),selection:{anchor:changes[0].block.from},annotations:[isolateHistory.of('full'),Transaction.userEvent.of('input.sandbox')],scrollIntoView:true})
          onClose();requestAnimationFrame(() => { if (view.dom.isConnected) view.focus() })
        }}/>
      })
    } catch {showErrorToast('无法打开 Sandbox 编辑器，原文未修改')}
  },[viewRef,openDialog])
  const toolbarAction=useCallback((btn:import('./types').ToolbarBtn)=>{
    if(btn.name==='format')void openFormatter()
    else handleAction(btn)
  },[openFormatter,handleAction])

  // 7. onChange
  const handleChange = useCallback(
    (val: string) => onChange?.(val),
    [onChange],
  )

  // 8. CSS
  const containerClass = [
    styles.editor,
    toggleState.fullScreen ? styles.editorFullscreen : '',
    // Compact sizes supplied by callers apply only to the embedded editor.
    toggleState.fullScreen ? '' : className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={containerClass} data-editor-fullscreen={toggleState.fullScreen ? "true" : undefined}>
      <Toolbar onAction={toolbarAction} toggleState={toggleState} onEditSandbox={noSanitizePreview || /(?:`{3,}|~{3,})[ \t]*sandbox\b/i.test(value) ? openSandboxEditor : undefined} />

      <div className={styles.ground}>
        {/* 编辑区 */}
        <div
          className={[
            styles.pane,
            styles.paneEditor,
            toggleState.editorHidden ? styles.paneHidden : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <CodeMirror
            ref={viewRef}
            value={value}
            autoFocus={autoFocus}
            onChange={handleChange}
            extensions={extensions}
            onCreateEditor={onCreateEditor}
            basicSetup={{
              lineNumbers: true,
              highlightActiveLine: true,
              foldGutter: false,
              // @ 提及 / 表情补全需要（候选源由 completions.ts 提供）
              autocompletion: true,
              bracketMatching: false,
              closeBrackets: false,
              indentOnInput: true,
            }}
            placeholder="输入 Markdown…"
            height="100%"
          />
        </div>

        {/* 预览区 */}
        {!toggleState.previewHidden && (
          <div
            className={[
              styles.pane,
              styles.panePreview,
              toggleState.editorHidden ? styles.paneFull : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <div ref={previewRef} className={styles.previewArea}>
              <div
                className={`wiki-body ${styles.previewContent} ${previewClassName ?? ''}`}
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          </div>
        )}
      </div>

      {dialog && (
        <Dialog
          request={dialog.request}
          onFinish={handleFinishDialog}
          onClose={closeDialog}
        />
      )}

      {mentionPortals}
    </div>
  )
}
