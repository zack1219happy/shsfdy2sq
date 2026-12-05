import { createMarkdownRenderer } from './markdown-core'

// For Markdown without dollar-delimited math or fences; grammar and sanitation
// are identical to the complete renderer.
export const { renderMarkdownWithRegistry } = createMarkdownRenderer()
