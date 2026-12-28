export const TOOL_SLUGS = [
    'argentina-tourist-payment-calculator',
    'brazil-pix-tourist-calculator',
    'freelancer-usd-salary-calculator',
] as const

export type ToolSlug = (typeof TOOL_SLUGS)[number]

export const TOOL_LOCALES = ['en', 'es-419', 'es-ar', 'pt-br'] as const
export type ToolLocale = (typeof TOOL_LOCALES)[number]

export const LOCALIZED_TOOL_LOCALES = ['es-419', 'es-ar', 'pt-br'] as const
export type LocalizedToolLocale = (typeof LOCALIZED_TOOL_LOCALES)[number]
