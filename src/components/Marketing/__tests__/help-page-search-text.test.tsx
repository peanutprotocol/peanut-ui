/** @jest-environment node */
/** TASK-24047: the help page hands the search the words of the body it serves, never the body itself. */
import React from 'react'

jest.mock('@/lib/content', () => ({
    helpHubLocales: () => ['en', 'pt-br'],
    readSingletonContent: () => null,
    isPublished: () => false,
    listContentSlugs: () => ['withdraw-bank'],
    helpArticleTitle: (title: string) => title,
    // the pt-br hub, served by the English file
    readPageContentLocalizedResolved: () => ({
        lang: 'en',
        content: {
            frontmatter: { title: 'Withdraw', description: 'Bank', slug: 'withdraw-bank' },
            body: '<Step title="Enter details">Use the CLABE. Use the CLABE.</Step>',
        },
    }),
}))
jest.mock('@/lib/mdx', () => ({ renderContent: jest.fn() }))
jest.mock('@/components/Marketing/ContentPage', () => ({ ContentPage: () => null }))
jest.mock('@/components/Marketing/mdx/Hero', () => ({ Hero: () => null }))
jest.mock('@/components/Marketing/HelpLanding', () => ({ __esModule: true, default: () => null }))

import HelpPage from '@/app/[locale]/(marketing)/help/page'
import HelpLanding from '@/components/Marketing/HelpLanding'

function find(node: React.ReactNode, type: unknown): React.ReactElement<Record<string, unknown>> | undefined {
    for (const child of React.Children.toArray(node)) {
        if (!React.isValidElement<{ children?: React.ReactNode }>(child)) continue
        if (child.type === type) return child as React.ReactElement<Record<string, unknown>>
        const found = find(child.props.children, type)
        if (found) return found
    }
    return undefined
}

it('passes the unique words of the served body', async () => {
    const page = await HelpPage({ params: Promise.resolve({ locale: 'pt-br' }) })
    const [served] = find(page, HelpLanding)!.props.articles as Record<string, unknown>[]

    expect(served.searchText).toBe('enter details use the clabe')
    expect(served).not.toHaveProperty('body')
})
