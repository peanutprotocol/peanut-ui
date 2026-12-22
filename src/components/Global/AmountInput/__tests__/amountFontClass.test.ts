import { amountFontClass } from '../amountFontClass'

// Hugo, Release 174: ARS 1.000.000 ran under the swap icon
it.each([
    ['', 'text-heading-big-input'],
    ['950', 'text-heading-big-input'],
    ['10.000', 'text-heading-big-input'],
    ['236.000', 'text-heading-l'],
    ['1.000.000', 'text-heading-l'],
    ['236.000,50', 'text-heading-m'],
    ['10.000.000', 'text-heading-m'],
])('"%s" uses %s', (text, token) => {
    expect(amountFontClass(text)).toBe(token)
})
