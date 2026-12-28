/** TASK-24047: Help Center search also finds words that only an article body holds. */
import { fireEvent } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import HelpLanding from '../HelpLanding'
import { toSearchText } from '../helpSearch'

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

const article = (slug: string, title: string, category: string, body: string, lang = 'pt-br') => ({
    slug,
    href: `/${lang}/help/${slug}`,
    title,
    description: 'Ajuda',
    category,
    lang,
    searchText: toSearchText(body),
})

const ARTICLES = [
    article('passkeys', 'Passkeys', 'Conta', 'Reach your account on each device. <Callout variant="info">ok</Callout>'),
    article(
        'withdraw-bank',
        'Withdraw to a bank account',
        'Saques',
        `<Steps title="Make a withdrawal">
<Step title="Enter recipient details">Use the IBAN or CLABE, then **confirm**.</Step>
</Steps>
<FAQItem question="Does a same-day wire cost more?">Yes.</FAQItem>
<RelatedLink href="/help/fees-pricing">Fees</RelatedLink>
[quote](/help/quotes)`,
        'en'
    ),
    article('deposit-bank', '银行充值', '存款', '请使用银行转账完成充值。也支持Pix付款。', 'zh-hans'),
]

const search = (query: string, articles = ARTICLES) => {
    const view = renderWithIntl(
        <HelpLanding
            articles={articles}
            categories={['Conta', 'Saques', '存款']}
            locale="pt-br"
            strings={{
                searchPlaceholder: 'Search',
                clearSearch: 'Clear',
                noResults: 'Nothing matches your search.',
                cantFind: '',
                cantFindDesc: '',
                inEnglish: 'Em inglês',
            }}
        />
    )
    fireEvent.change(view.getByRole('textbox'), { target: { value: query } })
    const slugs = [...view.container.querySelectorAll('a[href*="/help/"]')].map((a) =>
        a.getAttribute('href')!.split('/').pop()
    )
    return { ...view, slugs }
}

it.each([
    ['a word only a body holds, in an article the hub serves in English', 'CLABE', ['withdraw-bank']],
    ['the start of a word', 'recipi', ['withdraw-bank']],
    ['words from a component attribute, in any order', 'wire same-day', ['withdraw-bank']],
    ['a title word and a body word together', 'bank iban', ['withdraw-bank']],
    ['a Chinese phrase inside a sentence', '银行转账', ['deposit-bank']],
    ['a Latin name written inside Chinese text', 'pix', ['deposit-bank']],
])('finds %s', (_what, query, expected) => {
    expect(search(query).slugs).toEqual(expected)
})

it.each([
    ['a nonsense word', 'zzzqqq'],
    ['the middle of a body word', 'ach'],
    ['markup and link targets', 'href fees-pricing'],
    ['a component prop that is not text', 'variant info'],
])('does not match %s', (_what, query) => {
    const view = search(query)
    expect(view.slugs).toEqual([])
    expect(view.getByText('Nothing matches your search.')).toBeInTheDocument()
})

it('lists a title match first, then a description match, whatever their categories', () => {
    const articles = [
        article('passkeys', 'Passkeys', 'Conta', 'Your limits do not change on a new device.'),
        { ...article('fees', 'Fees', 'Saques', 'No charge.'), description: 'Fees and limits' },
        article('limits', 'Transaction limits', '存款', 'Per day.'),
    ]
    const view = search('limits', articles)
    expect(view.slugs).toEqual(['limits', 'fees', 'passkeys'])
    expect(view.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['存款', 'Saques', 'Conta'])
})

it('shows every article for an empty query', () => {
    expect(search('  ').slugs).toEqual(['passkeys', 'withdraw-bank', 'deposit-bank'])
})

it('keeps each word once', () => {
    expect(toSearchText('Pix pix PIX. Send with Pix!')).toBe('pix send with')
})
