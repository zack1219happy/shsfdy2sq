'use client'
import type { FormatResult, FormatRule } from '@/lib/wiki-formatter'
import styles from '@/styles/markdown-editor.module.css'
import { ModalActions } from '@/components/Modal'
import TextDiff from '@/components/TextDiff'
import modalStyles from '@/styles/modal.module.css'

const labels:Record<FormatRule,string> = {
  person:'人物引用',separator:'分割线',blank:'空行',math:'公式定界符',spacing:'中英文、数字与公式空格',paragraph:'段落换行',
}
export default function FormatterPreview({original,result,onApply,onCancel}:{
  original:string; result:FormatResult; onApply:()=>void; onCancel:()=>void
}){
  const changed=original!==result.text
  return <div className={styles.formatPreview}>
    <p>{changed?'请核对修改，确认后一次性应用。不会自动提交正文。':'没有可自动应用的修改。'}</p>
    {changed&&<ul className={styles.formatCounts}>{(Object.keys(labels) as FormatRule[]).filter(k=>result.counts[k]>0).map(k=><li key={k}>{labels[k]}：{result.counts[k]} 处</li>)}</ul>}
    {result.ambiguous.length>0&&<p role="status">以下人名存在歧义，已保留原文：{result.ambiguous.join('、')}</p>}
    {changed && <TextDiff oldText={original} newText={result.text} />}
    <ModalActions>
      <button type="button" className={modalStyles.dialogBtn+' '+modalStyles.dialogBtnCancel} onClick={onCancel}>取消</button>
      {changed&&<button type="button" className={modalStyles.dialogBtn+' '+modalStyles.dialogBtnConfirm} onClick={onApply}>应用格式化</button>}
    </ModalActions>
  </div>
}
