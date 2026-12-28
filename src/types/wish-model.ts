/** Database-managed model option for the wishing pool. */
export interface WishModelOption {
  value: string
  label: string
  emoji: string
  desc: string
  costNote: string | null
  billing: 'weekly-quota' | 'free'
  quotaMultiplier: number | null
  active: boolean
  sortOrder: number
}
