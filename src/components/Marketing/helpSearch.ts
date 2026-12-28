/**
 * Help Center search over article bodies (TASK-24047). The server turns each body into a list of its unique words
 * (`toSearchText`), so the page ships that list instead of the full prose; the client matches the query against it.
 */

/** Chinese has no spaces between words, so a run of Han characters is kept whole and matched by substring. */
const WORDS = /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu
const HAN = /\p{Script=Han}/u

/** Component attributes a reader sees as text (`<Step title="…">`); the others are wiring (`href`, `variant`). */
const TEXT_ATTRIBUTE = /\b(?:title|subtitle|question|text)=(?:"([^"]*)"|'([^']*)')/g

export function searchWords(text: string): string[] {
    return text.toLowerCase().match(WORDS) ?? []
}

export function toSearchText(mdx: string): string {
    const prose = mdx
        .replace(/```[\s\S]*?```|\{\/\*[\s\S]*?\*\/\}|<!--[\s\S]*?-->/g, ' ')
        .replace(/<\/?[A-Za-z](?:"[^"]*"|'[^']*'|[^<>"'])*>/g, (tag) =>
            [...tag.matchAll(TEXT_ATTRIBUTE)].map((match) => ` ${match[1] ?? match[2]} `).join('')
        )
        // markdown link targets
        .replace(/\]\([^)]*\)/g, '] ')
    return [...new Set(searchWords(prose))].join(' ')
}

export interface SearchableArticle {
    title: string
    description: string
    category: string
    searchText: string
}

/** Lower is better: every word in the title (0), else in the title, description or category (1), else the body too (2). */
export function matchRank(article: SearchableArticle, words: string[]): number {
    const title = article.title.toLowerCase()
    if (words.every((word) => title.includes(word))) return 0
    const heading = `${title} ${article.description} ${article.category}`.toLowerCase()
    return words.every((word) => heading.includes(word)) ? 1 : 2
}

/** Every query word must appear. In a body it must start a word, or "ach" would find "each". */
export function matchesSearch(article: SearchableArticle, words: string[]): boolean {
    const heading = `${article.title} ${article.description} ${article.category}`.toLowerCase()
    const body = ` ${article.searchText}`
    return words.every((word) => heading.includes(word) || body.includes(HAN.test(word) ? word : ` ${word}`))
}
