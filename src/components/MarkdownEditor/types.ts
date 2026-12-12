/* ============================================
   MarkdownEditor — 类型定义
   ============================================ */

import type { ReactNode } from 'react'
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons'

// ---------- 工具栏按钮 ----------

/** 按钮 action 类型 */
export type BtnActionType = 'insert' | 'legacy' | 'request' | 'function'

export interface ToolbarBtn {
  name: string
  icon?: IconDefinition | ((state: ToggleState) => IconDefinition)
  /** 可以是静态字符串，也可以是运行时从 state 解析的函数 */
  title?: string | ((state: ToggleState) => string)
  /** 按钮上显示的文字（仅当 icon 不可用时） */
  content?: string | ((state: ToggleState) => string)
  action: ToolbarAction
}

export type ToolbarAction =
  | InsertAction
  | LegacyAction
  | RequestAction
  | FunctionAction

export interface InsertAction {
  type: 'insert'
  /** [prefix, suffix] — 包裹选中文本，或仅 prefix（纯插入） */
  value: string | [string, string]
}

export interface LegacyAction {
  type: 'legacy'
  event: 'hide' | 'fullScreen' | 'scrollSync'
}

export interface RequestAction {
  type: 'request'
  dialog: DialogRequest
}

export interface FunctionAction {
  type: 'function'
  fn: (ctx: ToolbarContext) => void
}

// ---------- 工具栏上下文（运行时传入） ----------

export interface ToolbarContext {
  /** 插入/包裹文本，同 replaceSelection */
  dispatch: (value: string | [string, string]) => void
  openDialog: (request: DialogRequest) => void
  toggleState: ToggleState
  setToggleState: (fn: (prev: ToggleState) => ToggleState) => void
}

// ---------- Toggle 状态 ----------

export interface ToggleState {
  fullScreen: boolean
  /** 预览是否隐藏（= 编辑器独占宽度） */
  previewHidden: boolean
  /** 是否隐藏编辑器（= 预览独占宽度） */
  editorHidden: boolean
  scrollSyncEnabled: boolean
}

// ---------- 对话框 ----------

export type DialogType = 'form' | 'tab' | 'component'

export interface DialogField {
  type: 'text' | 'select' | 'code'
  name: string
  label: string
  placeholder?: string
  defaultValue?: string
  options?: { label: string; value: string }[]
}

export interface DialogTab {
  name: string
  title: string
  fields: DialogField[]
}

export interface DialogRequest {
  type: DialogType
  title: string
  size?: 'wide'
  fields?: DialogField[]
  tabs?: DialogTab[]
  /** 用户填写完成后调用，返回要插入的 markdown 字符串 */
  fn: (data: Record<string, string>) => string
  /** 当 type 为 'component' 时，渲染此组件替代表单 */
  render?: (helpers: { onFinish: (data: Record<string, string>) => void; onClose: () => void }) => ReactNode
}

// ---------- 编辑器配置 ----------

export interface MarkdownEditorConfig {
  /** 初始显示预览，默认 true */
  preview?: boolean
  /** 初始全屏，默认 false */
  fullScreen?: boolean
  /** 初始启用滚动同步，默认 true */
  scrollSync?: boolean
}

// ---------- 组件 Props ----------

export interface EditorProps {
  value: string
  onChange: (value: string) => void
  /** Focus the editor when explicitly opened by a user. */
  autoFocus?: boolean
  config?: MarkdownEditorConfig
  className?: string
  /** 预览内容容器的附加类名（用于按实际正文环境渲染预览，如评论的 pre-wrap 换行） */
  previewClassName?: string
  /** 标题→slug 映射，传入后预览面板启用 [[WikiLink]] 渲染 */
  titleSlugMap?: Record<string, string>
  /** 文件名→图片 URL 映射（如 wiki _assets/ 的 base64），传入后预览面板渲染 DB 图片 */
  assetsMap?: Record<string, string>
  /** 按 Ctrl+Enter 时触发（用于私信等场景的快捷发送） */
  onSubmit?: (text: string) => boolean | void | Promise<void>
  /** Optional shared submit entry point, e.g. for a button outside the editor. */
  submitRef?: React.Ref<{ submit: () => void }>
  /** 预览时允许隔离沙箱运行（用于已启用 JS 的文章） */
  noSanitizePreview?: boolean
  /**
   * 表情身份。默认用当前登录者（写自己的内容）。
   * wiki / 公告这类无主内容传 null：预览不解析表情、{ 补全也关掉。
   */
  contextUserId?: string | null
}
