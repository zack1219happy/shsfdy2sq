/** Global non-blocking feedback. Field validation belongs next to the field. */
export type ToastKind = 'success' | 'error' | 'warning' | 'info'

export function showToast(message: string, kind: ToastKind = 'info'): void {
  if (typeof window === 'undefined' || !message.trim()) return
  window.dispatchEvent(new CustomEvent('show-toast', { detail: { message, kind } }))
}

export const showSuccessToast = (message: string) => showToast(message, 'success')
export const showErrorToast = (message: string) => showToast(message, 'error')
export const showWarningToast = (message: string) => showToast(message, 'warning')
export const showInfoToast = (message: string) => showToast(message, 'info')

export function errorMessage(cause: unknown, fallback = '操作失败，请重试'): string {
  if (typeof cause === 'object' && cause !== null && 'message' in cause && typeof cause.message === 'string' && cause.message.trim()) return cause.message
  return fallback
}

export interface Confirmation {
  title: string
  message?: string
  confirmLabel: string
  destructive?: boolean
}

export interface ConfirmationRequest extends Confirmation {
  resolve: (accepted: boolean) => void
}

/** Fail closed if the host is not mounted. Never fall back to native browser prompts. */
export function confirmAction(options: Confirmation): Promise<boolean> {
  return new Promise(resolve => {
    if (typeof window === 'undefined') { resolve(false); return }
    const event = new CustomEvent<ConfirmationRequest>('confirm-action', {
      detail: { ...options, resolve }, cancelable: true,
    })
    if (window.dispatchEvent(event)) resolve(false)
  })
}
