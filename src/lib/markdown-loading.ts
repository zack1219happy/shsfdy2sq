/** Detect capabilities rather than treating every inline Markdown marker as rich content.
 * False positives only cost a larger download. Dollar math and fenced code are
 * detected even inside blockquotes, list items and nested fold blocks.
 */
export const MARKDOWN_MATH = 1
export const MARKDOWN_CODE = 2

export function getMarkdownFeatures(content: string): number {
  return (content.includes('$') ? MARKDOWN_MATH : 0) |
    (/`{3,}|~{3,}/.test(content) ? MARKDOWN_CODE : 0)
}

export function needsFullMarkdownRenderer(content: string): boolean {
  return getMarkdownFeatures(content) !== 0
}

/** Only literal paragraphs without markup, automatic links or typography rewrites. */
export function isLiteralMarkdownParagraph(content: string): boolean {
  return !!content && content === content.trim() &&
    /^[\p{L}\p{N}\p{M}\p{Zs}\p{Extended_Pictographic}，。！？、；（）【】《》：…]+$/u.test(content)
}
