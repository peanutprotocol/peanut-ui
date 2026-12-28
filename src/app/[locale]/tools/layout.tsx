import { notFound } from 'next/navigation'
import { HtmlLang } from '@/components/Marketing/HtmlLang'
import { LocaleSuggestion } from '@/components/Marketing/LocaleSuggestion'
import { RouteIntl } from '@/components/Marketing/RouteIntl'
import { isValidLocale } from '@/i18n/config'

interface LayoutProps {
    children: React.ReactNode
    params: Promise<{ locale: string }>
}

/**
 * Lives outside `(marketing)/` so StarLpPage remains the sole `<main>` and `<Footer>` owner.
 */
export default async function LocalizedToolsLayout({ children, params }: LayoutProps) {
    const { locale } = await params
    if (!isValidLocale(locale)) notFound()

    return (
        <RouteIntl locale={locale}>
            <HtmlLang locale={locale} />
            <LocaleSuggestion locale={locale} />
            {children}
        </RouteIntl>
    )
}
