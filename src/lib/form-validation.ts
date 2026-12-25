/** Validate the final value without altering the user's editable draft. */
export function textError(value: string, max: number, label: string, required = true, trim = true): string {
  const final = trim ? value.trim() : value
  if (required && !final) return '请输入' + label
  return Array.from(final).length > max ? label + '最多 ' + max + ' 个字符' : ''
}
export function integerError(value: string, min: number, max = 2147483647, required = true): string {
  const final = value.trim()
  if (!final) return required ? '请输入整数' : ''
  if (!/^[+-]?\d+$/.test(final) || !Number.isSafeInteger(Number(final))) return '请输入有效整数'
  const number = Number(final)
  if (number < min || number > max) return '请输入 ' + min + '–' + max + ' 之间的整数'
  return ''
}
export function invalidField(error: string, visible: boolean) {
  return { 'aria-invalid': visible && Boolean(error), title: visible && error ? error : undefined }
}
