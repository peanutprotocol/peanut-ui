import { BASE_URL } from '@/constants/general.consts'

const baseUrl = BASE_URL || 'https://peanut.me'

function stripMarkdownForSchema(text: string): string {
    return text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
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
    schemaType?: 'Article' | 'BlogPosting'
    datePublished?: string
    dateModified?: string
    inLanguage?: string
}

export function articleSchema({
    title,
    description,
    url,
    schemaType = 'Article',
    datePublished,
    dateModified,
    inLanguage,
}: ArticleMeta) {
    return {
        '@context': 'https://schema.org',
        '@type': schemaType,
        headline: title,
        description,
        url: `${baseUrl}${url}`,
        ...(inLanguage ? { inLanguage } : {}),
        ...(datePublished ? { datePublished } : {}),
        ...(dateModified ? { dateModified } : {}),
        author: {
            '@type': 'Organization',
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
