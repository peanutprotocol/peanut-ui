import { BASE_URL } from '@/constants/general.consts'

const baseUrl = BASE_URL || 'https://peanut.me'

function stripMarkdownForSchema(text: string): string {
    return text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/(^|[^\w])_([^_]+)_(?=[^\w]|$)/g, '$1$2')
        .replace(/~~([^~]+)~~/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
}

export function faqSchema(faqs: { question: string; answer: string }[], inLanguage?: string) {
    if (faqs.length === 0) return null

    return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        ...(inLanguage ? { inLanguage } : {}),
        mainEntity: faqs.map((faq) => ({
            '@type': 'Question',
            name: stripMarkdownForSchema(faq.question),
            acceptedAnswer: {
                '@type': 'Answer',
                text: stripMarkdownForSchema(faq.answer),
            },
        })),
    }
}

export interface ArticleMeta {
    title: string
    description: string
    url: string
    image?: string
    schemaType?: 'Article' | 'BlogPosting'
    datePublished?: string
    dateModified?: string
    inLanguage?: string
}

export function articleSchema({
    title,
    description,
    url,
    image = `${baseUrl}/metadata-img.png`,
    schemaType = 'Article',
    datePublished,
    dateModified,
    inLanguage,
}: ArticleMeta) {
    const canonicalUrl = `${baseUrl}${url}`
    return {
        '@context': 'https://schema.org',
        '@type': schemaType,
        headline: title,
        description,
        url: canonicalUrl,
        image,
        mainEntityOfPage: {
            '@type': 'WebPage',
            '@id': canonicalUrl,
        },
        ...(inLanguage ? { inLanguage } : {}),
        ...(datePublished ? { datePublished } : {}),
        ...(dateModified ? { dateModified } : {}),
        author: {
            '@type': 'Organization',
            '@id': `${baseUrl}/#organization`,
            name: 'Peanut',
            url: baseUrl,
        },
        publisher: {
            '@type': 'Organization',
            '@id': `${baseUrl}/#organization`,
            name: 'Peanut',
            url: baseUrl,
            logo: {
                '@type': 'ImageObject',
                url: `${baseUrl}/icons/icon-512x512-maskable.png`,
                width: 512,
                height: 512,
            },
        },
    }
}
