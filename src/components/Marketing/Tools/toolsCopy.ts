import type { StarLpFaqItem } from '@/components/Marketing/StarLp/starLp.types'
import type { ToolLocale, ToolSlug } from '@/lib/seo/tools.types'
import type { SalaryCorridor } from './salary-calculator.utils'

export interface ToolMetaCopy {
    title: string
    description: string
    ogTitle: string
    ogSubtitle: string
    schemaName: string
    schemaDescription: string
    breadcrumbName: string
}

export interface TouristCalculatorCopy {
    country: string
    headlineLines: readonly [string, string]
    leadLive: string
    leadFallback: string
    leadBeatsCard?: string
    firstStep: string
    secondStep: string
    thirdStepFallback: string
    thirdStepBeatsCard?: (roundedPct: number) => string
    ifYouSpend: string
    amountAriaLabel: (currency: 'ARS' | 'BRL') => string
    indicativePrefix: string
    srSummary: (usd: string, local: string, currency: 'ARS' | 'BRL') => string
    whatItCostsYou: string
    bestBadge: string
    withPeanut: string
    arsPeanutNote: string
    brlPeanutNote: string
    vsLabel: string
    withYourCard: string
    cardLiveNote: string
    cardHypotheticalNote: (feePct: number) => string
    youSave: (diff: string) => string
    pctLess: (pct: string) => string
    hypotheticalCardMore: (diff: string) => string
    hypotheticalCardLess: (diff: string) => string
    yourCardLess: (diff: string) => string
    bothCostSame: string
    enterAmountToCompare: string
    ctaLabel: string
    brlFooterLive: string
    brlFooterFallback: string
    arsFooterLive: string
    arsFooterFallback: (isLive: boolean, gap: number, fee: number) => string
    footerCheckApp: string
    navAriaLabel: string
    qrGuideLabel: string
    travelerGuideLabel: string
    faqHeading: string
    faqs: StarLpFaqItem[]
    footnote?: string
}

export interface FreelancerCalculatorCopy {
    headlineLines: readonly [string, string]
    lead: string
    steps: readonly [string, string, string]
    corridorAriaLabel: string
    corridorNotes: Record<SalaryCorridor, string>
    invoiceInputLabel: string
    invoiceAriaLabel: string
    indicativeRatePrefix: string
    illustrativeRatePrefix: string
    achReceiveNote: string
    youKeepInPeanut: string
    achFeeBadge: string
    compareToggleLabel: string
    platformPctFeeLabel: string
    flatUsdFeeLabel: string
    hypotheticalMonthlySaved: string
    over12Months: string
    perMonthSuffix: string
    perYearSuffix: string
    ctaLabel: string
    footerNotABank: string
    footerIndicativeRates: string
    navAriaLabel: string
    accountsGuideLabel: string
    remoteWorkersGuideLabel: string
    getPaidGuideLabel: string
    faqHeading: string
    faqs: StarLpFaqItem[]
    footnote: string
}

/**
 * Verbatim tax disclaimers from mono/content/_system/guidelines/tax-disclaimer.md.
 * Do not paraphrase — tested verbatim in toolsCopy.test.ts.
 */
export const BRAZIL_TAX_DISCLAIMER: Record<ToolLocale, string> = {
    en: 'Tax information on this page is general information, not tax advice. Tax treatment depends on the transaction, your circumstances, and current rules. Consult a qualified tax professional about your situation.',
    'es-419':
        'La información sobre impuestos de esta página es general y no constituye asesoría fiscal. El tratamiento depende de la operación, tu situación y las normas vigentes. Consulta a un profesional sobre tu caso.',
    'es-ar':
        'La información sobre impuestos de esta página es general y no constituye asesoría fiscal. El tratamiento depende de la operación, tu situación y las normas vigentes. Consultá con un profesional sobre tu caso.',
    'pt-br':
        'As informações sobre impostos nesta página são gerais e não constituem orientação tributária. O tratamento depende da operação, da sua situação e das regras vigentes. Consulte um profissional sobre o seu caso.',
}

const NOT_A_BANK_PREFIX: Record<ToolLocale, string> = {
    en: 'Peanut is not a bank. Accounts may not be available where you live.',
    'es-419': 'Peanut no es un banco. Es posible que las cuentas no estén disponibles donde vives.',
    'es-ar': 'Peanut no es un banco. Es posible que las cuentas no estén disponibles donde vivís.',
    'pt-br': 'O Peanut não é um banco. As contas podem não estar disponíveis onde você mora.',
}

export const TOOL_METADATA_COPY: Record<ToolSlug, Record<ToolLocale, ToolMetaCopy>> = {
    'argentina-tourist-payment-calculator': {
        en: {
            title: 'Argentina Tourist Payment Calculator (QR vs Card) | Peanut',
            description:
                'Compare the cost of a Mercado Pago QR payment with your card in Argentina. Enter a peso bill to see what it costs in dollars.',
            ogTitle: 'Argentina Tourist Payment Calculator',
            ogSubtitle: 'Compare Mercado Pago QR with your foreign card in Argentina.',
            schemaName: 'Argentina Tourist Payment Calculator (Mercado Pago QR vs Foreign Card)',
            schemaDescription: 'Compare the dollar cost of a peso bill with Peanut and a foreign card.',
            breadcrumbName: 'Argentina Tourist Payment Calculator',
        },
        'es-419': {
            title: 'Calculadora de pagos para turistas en Argentina (QR vs tarjeta) | Peanut',
            description:
                'Compara el costo de pagar un QR de Mercado Pago con tu tarjeta extranjera en Argentina. Ingresa un monto en pesos para ver cuánto cuesta en dólares.',
            ogTitle: 'Calculadora de pagos en Argentina',
            ogSubtitle: 'Compara pagar con QR de Mercado Pago frente a tu tarjeta extranjera en Argentina.',
            schemaName: 'Calculadora de pagos para turistas en Argentina (QR de Mercado Pago vs tarjeta extranjera)',
            schemaDescription:
                'Compara el costo en dólares de una compra en pesos con Peanut y una tarjeta extranjera.',
            breadcrumbName: 'Calculadora de pagos en Argentina',
        },
        'es-ar': {
            title: 'Calculadora de pagos para turistas en Argentina (QR vs tarjeta) | Peanut',
            description:
                'Compará el costo de pagar un QR de Mercado Pago con tu tarjeta del exterior en Argentina. Ingresá un monto en pesos para ver cuánto sale en dólares.',
            ogTitle: 'Calculadora de pagos en Argentina',
            ogSubtitle: 'Compará pagar con QR de Mercado Pago frente a tu tarjeta del exterior en Argentina.',
            schemaName: 'Calculadora de pagos para turistas en Argentina (QR de Mercado Pago vs tarjeta del exterior)',
            schemaDescription:
                'Compará el costo en dólares de una compra en pesos con Peanut y una tarjeta del exterior.',
            breadcrumbName: 'Calculadora de pagos en Argentina',
        },
        'pt-br': {
            title: 'Calculadora de pagamentos para turistas na Argentina (QR vs cartão) | Peanut',
            description:
                'Compare o custo de pagar um QR do Mercado Pago com seu cartão estrangeiro na Argentina. Digite um valor em pesos para ver quanto custa em dólares.',
            ogTitle: 'Calculadora de pagamentos na Argentina',
            ogSubtitle: 'Compare pagar com QR do Mercado Pago e com seu cartão estrangeiro na Argentina.',
            schemaName: 'Calculadora de pagamentos para turistas na Argentina (QR Mercado Pago vs cartão estrangeiro)',
            schemaDescription:
                'Compare o custo em dólares de uma compra em pesos com o Peanut e um cartão estrangeiro.',
            breadcrumbName: 'Calculadora de pagamentos na Argentina',
        },
    },
    'brazil-pix-tourist-calculator': {
        en: {
            title: 'Brazil Pix Tourist Calculator (BRL/USD Rate, No CPF) | Peanut',
            description: 'Enter a price in reais to estimate a Pix payment in Brazil with Peanut. No CPF needed.',
            ogTitle: 'Brazil Pix Tourist Calculator',
            ogSubtitle: 'See the dollar cost of a Pix payment in reais, without a CPF.',
            schemaName: 'Brazil Pix Tourist Calculator (BRL/USD Rate, No CPF)',
            schemaDescription: 'Estimate the dollar cost of a Pix payment in reais in Brazil with Peanut.',
            breadcrumbName: 'Brazil Pix Tourist Calculator',
        },
        'es-419': {
            title: 'Calculadora de Pix para turistas en Brasil (tasa BRL/USD, sin CPF) | Peanut',
            description: 'Ingresa un precio en reales para estimar un pago con Pix en Brasil con Peanut. Sin CPF.',
            ogTitle: 'Calculadora de Pix en Brasil',
            ogSubtitle: 'Calcula cuánto cuesta en dólares un pago con Pix en reales, sin CPF.',
            schemaName: 'Calculadora de Pix para turistas en Brasil (tasa BRL/USD, sin CPF)',
            schemaDescription: 'Estima el costo en dólares de un pago con Pix en reales en Brasil con Peanut.',
            breadcrumbName: 'Calculadora de Pix en Brasil',
        },
        'es-ar': {
            title: 'Calculadora de Pix para turistas en Brasil (cotización BRL/USD, sin CPF) | Peanut',
            description: 'Ingresá un precio en reales para estimar un pago con Pix en Brasil con Peanut. Sin CPF.',
            ogTitle: 'Calculadora de Pix en Brasil',
            ogSubtitle: 'Calculá cuánto sale en dólares un pago con Pix en reales, sin CPF.',
            schemaName: 'Calculadora de Pix para turistas en Brasil (cotización BRL/USD, sin CPF)',
            schemaDescription: 'Estimá el costo en dólares de un pago con Pix en reales en Brasil con Peanut.',
            breadcrumbName: 'Calculadora de Pix en Brasil',
        },
        'pt-br': {
            title: 'Calculadora de Pix para turistas no Brasil (cotação BRL/USD, sem CPF) | Peanut',
            description: 'Digite um valor em reais para estimar um pagamento via Pix no Brasil com o Peanut. Sem CPF.',
            ogTitle: 'Calculadora de Pix no Brasil',
            ogSubtitle: 'Veja quanto custa em dólares um pagamento via Pix em reais, sem precisar de CPF.',
            schemaName: 'Calculadora de Pix para turistas no Brasil (cotação BRL/USD, sem CPF)',
            schemaDescription: 'Estime o custo em dólares de um pagamento via Pix em reais no Brasil com o Peanut.',
            breadcrumbName: 'Calculadora de Pix no Brasil',
        },
    },
    'freelancer-usd-salary-calculator': {
        en: {
            title: 'Freelancer USD Salary Calculator (ARS, BRL, EUR) | Peanut',
            description:
                'Estimate what you keep from a USD salary or contractor invoice with a US account in your name. Compare $0 Peanut ACH receive fees and live ARS, BRL, and EUR quotes.',
            ogTitle: 'Freelancer USD Salary Calculator',
            ogSubtitle: 'Estimate your USD salary in ARS, BRL, or EUR with $0 Peanut ACH receive fees.',
            schemaName: 'Freelancer USD Salary Calculator (ARS, BRL, EUR)',
            schemaDescription:
                'Estimate how much of your USD freelance salary or invoice you keep in ARS, BRL, or EUR with Peanut.',
            breadcrumbName: 'Freelancer USD Salary Calculator',
        },
        'es-419': {
            title: 'Calculadora de salario en USD para freelancers (ARS, BRL, EUR) | Peanut',
            description:
                'Estima cuánto te queda de tu salario o factura en USD con una cuenta en EE. UU. a tu nombre. Recibe pagos ACH con $0 de comisión de Peanut y consulta cotizaciones en ARS, BRL y EUR.',
            ogTitle: 'Calculadora de salario en USD',
            ogSubtitle: 'Estima tu salario en USD en ARS, BRL o EUR con $0 de comisión de Peanut al recibir por ACH.',
            schemaName: 'Calculadora de salario en USD para freelancers (ARS, BRL, EUR)',
            schemaDescription:
                'Estima cuánto te queda de tu salario o factura freelance en USD en ARS, BRL o EUR con Peanut.',
            breadcrumbName: 'Calculadora de salario en USD',
        },
        'es-ar': {
            title: 'Calculadora de sueldo en USD para freelancers (ARS, BRL, EUR) | Peanut',
            description:
                'Estimá cuánto te queda de tu sueldo o factura en USD con una cuenta en EE. UU. a tu nombre. Recibí pagos ACH con $0 de comisión de Peanut y consultá cotizaciones en ARS, BRL y EUR.',
            ogTitle: 'Calculadora de sueldo en USD',
            ogSubtitle: 'Estimá tu sueldo en USD en ARS, BRL o EUR con $0 de comisión de Peanut al recibir por ACH.',
            schemaName: 'Calculadora de sueldo en USD para freelancers (ARS, BRL, EUR)',
            schemaDescription:
                'Estimá cuánto te queda de tu sueldo o factura freelance en USD en ARS, BRL o EUR con Peanut.',
            breadcrumbName: 'Calculadora de sueldo en USD',
        },
        'pt-br': {
            title: 'Calculadora de salário em USD para freelancers (ARS, BRL, EUR) | Peanut',
            description:
                'Estime quanto você mantém do seu salário ou invoice em USD com uma conta nos EUA no seu nome. Receba via ACH com taxa zero do Peanut e veja cotações em ARS, BRL e EUR.',
            ogTitle: 'Calculadora de salário em USD',
            ogSubtitle: 'Estime seu salário em USD em ARS, BRL ou EUR com taxa zero do Peanut para receber via ACH.',
            schemaName: 'Calculadora de salário em USD para freelancers (ARS, BRL, EUR)',
            schemaDescription:
                'Estime quanto do seu salário ou invoice freelance em USD você recebe em ARS, BRL ou EUR com o Peanut.',
            breadcrumbName: 'Calculadora de salário em USD',
        },
    },
}

export const ARGENTINA_CALCULATOR_COPY: Record<ToolLocale, TouristCalculatorCopy> = {
    en: {
        country: 'Argentina',
        headlineLines: ['Pay like a local', 'in Argentina.'],
        leadLive: 'Scan QR codes with Peanut and compare with your card.',
        leadFallback: 'Scan QR codes with Peanut and compare with your card.',
        leadBeatsCard: 'Scan QR codes with Peanut and pay less than with your card.',
        firstStep: 'Scan QR',
        secondStep: 'Pay in dollars',
        thirdStepFallback: 'Lock your rate',
        thirdStepBeatsCard: (pct) => `Save ~${pct}%`,
        ifYouSpend: 'If you spend',
        amountAriaLabel: (currency) => `Amount in ${currency}`,
        indicativePrefix: 'Indicative · ',
        srSummary: (usd, local, currency) => `With Peanut you pay $${usd} USD for ${local} ${currency}.`,
        whatItCostsYou: 'What it costs you',
        bestBadge: 'Best',
        withPeanut: 'With Peanut',
        arsPeanutNote: 'Supported QRs · $0 fee',
        brlPeanutNote: 'Pix QR or key · $0 Peanut fee',
        vsLabel: 'vs',
        withYourCard: 'With your card',
        cardLiveNote: 'Visa or Mastercard',
        cardHypotheticalNote: (feePct) => `Hypothetical · ${feePct}% fee`,
        youSave: (diff) => `You save $${diff}`,
        pctLess: (pct) => `${pct}% less`,
        hypotheticalCardMore: (diff) => `Hypothetical card costs $${diff} more`,
        hypotheticalCardLess: (diff) => `Hypothetical card costs $${diff} less`,
        yourCardLess: (diff) => `Your card costs $${diff} less`,
        bothCostSame: 'Both cost about the same',
        enterAmountToCompare: 'Enter an amount to compare',
        ctaLabel: 'Get Peanut',
        brlFooterLive: 'Rates updated today.',
        brlFooterFallback: 'Indicative rate only.',
        arsFooterLive: 'Rates updated today. Card rates and fees vary.',
        arsFooterFallback: (isLive, gap, fee) =>
            `${isLive ? 'Peanut rate updated today.' : 'Indicative rates.'} Card rates and fees vary. Example assumes ${gap > 0 ? `${gap}% spread and ` : ''}${fee}% card fee.`,
        footerCheckApp: 'Check the final amount in the app before you pay.',
        navAriaLabel: 'Argentina payment guides',
        qrGuideLabel: 'How QR payments work',
        travelerGuideLabel: 'Full guide for travelers',
        faqHeading: 'FAQ.',
        faqs: [
            {
                id: 'how-it-works',
                question: 'Can I pay without a DNI?',
                answer: 'Yes. Verify with your passport and a selfie, add dollars to Peanut, then scan the merchant’s Mercado Pago QR.',
            },
            {
                id: 'card-vs-qr',
                question: 'Which costs less, QR or card?',
                answer: 'It depends on the exchange rates and your foreign card’s issuer fee. Enter the peso bill to compare the same purchase.',
            },
            {
                id: 'supported-codes',
                question: 'Which QR codes work?',
                answer: 'Peanut supports Mercado Pago merchant codes. MODO and Cuenta DNI codes aren’t supported.',
            },
        ],
    },
    'es-419': {
        country: 'Argentina',
        headlineLines: ['Paga como local', 'en Argentina.'],
        leadLive: 'Escanea códigos QR con Peanut y compara con tu tarjeta.',
        leadFallback: 'Escanea códigos QR con Peanut y compara con tu tarjeta.',
        leadBeatsCard: 'Escanea códigos QR con Peanut y paga menos que con tu tarjeta.',
        firstStep: 'Escanea el QR',
        secondStep: 'Paga en dólares',
        thirdStepFallback: 'Fija tu cotización',
        thirdStepBeatsCard: (pct) => `Ahorra ~${pct}%`,
        ifYouSpend: 'Si gastas',
        amountAriaLabel: (currency) => `Monto en ${currency}`,
        indicativePrefix: 'Indicativa · ',
        srSummary: (usd, local, currency) => `Con Peanut pagas $${usd} USD por ${local} ${currency}.`,
        whatItCostsYou: 'Cuánto te cuesta',
        bestBadge: 'Mejor',
        withPeanut: 'Con Peanut',
        arsPeanutNote: 'QR compatibles · $0 comisión',
        brlPeanutNote: 'QR o clave Pix · $0 comisión de Peanut',
        vsLabel: 'vs',
        withYourCard: 'Con tu tarjeta',
        cardLiveNote: 'Visa o Mastercard',
        cardHypotheticalNote: (feePct) => `Hipotético · ${feePct}% comisión`,
        youSave: (diff) => `Ahorras $${diff}`,
        pctLess: (pct) => `${pct}% menos`,
        hypotheticalCardMore: (diff) => `La tarjeta hipotética cuesta $${diff} más`,
        hypotheticalCardLess: (diff) => `La tarjeta hipotética cuesta $${diff} menos`,
        yourCardLess: (diff) => `Tu tarjeta cuesta $${diff} menos`,
        bothCostSame: 'Ambos cuestan casi lo mismo',
        enterAmountToCompare: 'Ingresa un monto para comparar',
        ctaLabel: 'Obtener Peanut',
        brlFooterLive: 'Cotizaciones actualizadas hoy.',
        brlFooterFallback: 'Solo cotización indicativa.',
        arsFooterLive: 'Cotizaciones actualizadas hoy. Las tasas y comisiones de tarjeta varían.',
        arsFooterFallback: (isLive, gap, fee) =>
            `${isLive ? 'Cotización de Peanut actualizada hoy.' : 'Cotizaciones indicativas.'} Las tasas y comisiones de tarjeta varían. El ejemplo asume ${gap > 0 ? `${gap}% de brecha y ` : ''}${fee}% de comisión de tarjeta.`,
        footerCheckApp: 'Revisa el monto final en la app antes de pagar.',
        navAriaLabel: 'Guías de pago en Argentina',
        qrGuideLabel: 'Cómo funcionan los pagos con QR',
        travelerGuideLabel: 'Guía completa para viajeros',
        faqHeading: 'Preguntas frecuentes.',
        faqs: [
            {
                id: 'how-it-works',
                question: '¿Puedo pagar sin DNI?',
                answer: 'Sí. Verifica tu cuenta con tu pasaporte y una selfie, agrega dólares a Peanut y escanea el código QR de Mercado Pago del comercio.',
            },
            {
                id: 'card-vs-qr',
                question: '¿Qué cuesta menos, QR o tarjeta?',
                answer: 'Depende del tipo de cambio y de la comisión que cobre el emisor de tu tarjeta extranjera. Ingresa el monto en pesos para comparar la misma compra.',
            },
            {
                id: 'supported-codes',
                question: '¿Qué códigos QR funcionan?',
                answer: 'Peanut es compatible con códigos QR de comercios de Mercado Pago. Los códigos de MODO y Cuenta DNI no son compatibles.',
            },
        ],
    },
    'es-ar': {
        country: 'Argentina',
        headlineLines: ['Pagá como local', 'en Argentina.'],
        leadLive: 'Escaneá códigos QR con Peanut y compará con tu tarjeta.',
        leadFallback: 'Escaneá códigos QR con Peanut y compará con tu tarjeta.',
        leadBeatsCard: 'Escaneá códigos QR con Peanut y pagá menos que con tu tarjeta.',
        firstStep: 'Escaneá el QR',
        secondStep: 'Pagá en dólares',
        thirdStepFallback: 'Fijá tu cotización',
        thirdStepBeatsCard: (pct) => `Ahorrá ~${pct}%`,
        ifYouSpend: 'Si gastás',
        amountAriaLabel: (currency) => `Monto en ${currency}`,
        indicativePrefix: 'Indicativa · ',
        srSummary: (usd, local, currency) => `Con Peanut pagás $${usd} USD por ${local} ${currency}.`,
        whatItCostsYou: 'Cuánto te sale',
        bestBadge: 'Mejor',
        withPeanut: 'Con Peanut',
        arsPeanutNote: 'QR compatibles · $0 comisión',
        brlPeanutNote: 'QR o clave Pix · $0 comisión de Peanut',
        vsLabel: 'vs',
        withYourCard: 'Con tu tarjeta',
        cardLiveNote: 'Visa o Mastercard',
        cardHypotheticalNote: (feePct) => `Hipotético · ${feePct}% comisión`,
        youSave: (diff) => `Ahorrás $${diff}`,
        pctLess: (pct) => `${pct}% menos`,
        hypotheticalCardMore: (diff) => `La tarjeta hipotética sale $${diff} más`,
        hypotheticalCardLess: (diff) => `La tarjeta hipotética sale $${diff} menos`,
        yourCardLess: (diff) => `Tu tarjeta sale $${diff} menos`,
        bothCostSame: 'Ambos salen casi lo mismo',
        enterAmountToCompare: 'Ingresá un monto para comparar',
        ctaLabel: 'Descargar Peanut',
        brlFooterLive: 'Cotizaciones actualizadas hoy.',
        brlFooterFallback: 'Solo cotización indicativa.',
        arsFooterLive: 'Cotizaciones actualizadas hoy. Las tasas y comisiones de tarjeta varían.',
        arsFooterFallback: (isLive, gap, fee) =>
            `${isLive ? 'Cotización de Peanut actualizada hoy.' : 'Cotizaciones indicativas.'} Las tasas y comisiones de tarjeta varían. El ejemplo asume ${gap > 0 ? `${gap}% de brecha y ` : ''}${fee}% de comisión de tarjeta.`,
        footerCheckApp: 'Revisá el monto final en la app antes de pagar.',
        navAriaLabel: 'Guías de pago en Argentina',
        qrGuideLabel: 'Cómo funcionan los pagos con QR',
        travelerGuideLabel: 'Guía completa para viajeros',
        faqHeading: 'Preguntas frecuentes.',
        faqs: [
            {
                id: 'how-it-works',
                question: '¿Puedo pagar sin DNI?',
                answer: 'Sí. Verificá tu cuenta con tu pasaporte y una selfie, cargá dólares en Peanut y escaneá el código QR de Mercado Pago del comercio.',
            },
            {
                id: 'card-vs-qr',
                question: '¿Qué conviene más, QR o tarjeta?',
                answer: 'Depende del tipo de cambio y de la comisión que cobre el emisor de tu tarjeta del exterior. Ingresá el monto en pesos para comparar la misma compra.',
            },
            {
                id: 'supported-codes',
                question: '¿Qué códigos QR funcionan?',
                answer: 'Peanut funciona con códigos QR de comercios de Mercado Pago. Los códigos de MODO y Cuenta DNI no son compatibles.',
            },
        ],
    },
    'pt-br': {
        country: 'Argentina',
        headlineLines: ['Pague como local', 'na Argentina.'],
        leadLive: 'Escaneie códigos QR com o Peanut e compare com seu cartão.',
        leadFallback: 'Escaneie códigos QR com o Peanut e compare com seu cartão.',
        leadBeatsCard: 'Escaneie códigos QR com o Peanut e pague menos que no seu cartão.',
        firstStep: 'Escaneie o QR',
        secondStep: 'Pague em dólares',
        thirdStepFallback: 'Trave sua cotação',
        thirdStepBeatsCard: (pct) => `Economize ~${pct}%`,
        ifYouSpend: 'Se você gastar',
        amountAriaLabel: (currency) => `Valor em ${currency}`,
        indicativePrefix: 'Indicativa · ',
        srSummary: (usd, local, currency) => `Com o Peanut você paga $${usd} USD por ${local} ${currency}.`,
        whatItCostsYou: 'Quanto custa para você',
        bestBadge: 'Melhor',
        withPeanut: 'Com o Peanut',
        arsPeanutNote: 'QRs compatíveis · taxa $0',
        brlPeanutNote: 'QR ou chave Pix · taxa $0 do Peanut',
        vsLabel: 'vs',
        withYourCard: 'Com seu cartão',
        cardLiveNote: 'Visa ou Mastercard',
        cardHypotheticalNote: (feePct) => `Hipotético · taxa de ${feePct}%`,
        youSave: (diff) => `Você economiza $${diff}`,
        pctLess: (pct) => `${pct}% menos`,
        hypotheticalCardMore: (diff) => `O cartão hipotético custa $${diff} a mais`,
        hypotheticalCardLess: (diff) => `O cartão hipotético custa $${diff} a menos`,
        yourCardLess: (diff) => `Seu cartão custa $${diff} a menos`,
        bothCostSame: 'Os dois custam quase o mesmo',
        enterAmountToCompare: 'Digite um valor para comparar',
        ctaLabel: 'Baixar Peanut',
        brlFooterLive: 'Cotações atualizadas hoje.',
        brlFooterFallback: 'Apenas cotação indicativa.',
        arsFooterLive: 'Cotações atualizadas hoje. As taxas e tarifas do cartão variam.',
        arsFooterFallback: (isLive, gap, fee) =>
            `${isLive ? 'Cotação do Peanut atualizada hoje.' : 'Cotações indicativas.'} As taxas e tarifas do cartão variam. O exemplo considera ${gap > 0 ? `spread de ${gap}% e ` : ''}tarifa de ${fee}% no cartão.`,
        footerCheckApp: 'Confira o valor final no app antes de pagar.',
        navAriaLabel: 'Guias de pagamento na Argentina',
        qrGuideLabel: 'Como funcionam os pagamentos por QR',
        travelerGuideLabel: 'Guia completo para viajantes',
        faqHeading: 'Perguntas frequentes.',
        faqs: [
            {
                id: 'how-it-works',
                question: 'Posso pagar sem DNI?',
                answer: 'Sim. Verifique sua conta com passaporte e uma selfie, adicione dólares no Peanut e escaneie o código QR do Mercado Pago do estabelecimento.',
            },
            {
                id: 'card-vs-qr',
                question: 'O que custa menos, QR ou cartão?',
                answer: 'Depende das cotações e da tarifa cobrada pelo emissor do seu cartão estrangeiro. Digite o valor em pesos para comparar a mesma compra.',
            },
            {
                id: 'supported-codes',
                question: 'Quais códigos QR funcionam?',
                answer: 'O Peanut é compatível com códigos QR de estabelecimentos do Mercado Pago. Códigos MODO e Cuenta DNI não são suportados.',
            },
        ],
    },
}

export const BRAZIL_CALCULATOR_COPY: Record<ToolLocale, TouristCalculatorCopy> = {
    en: {
        ...ARGENTINA_CALCULATOR_COPY.en,
        country: 'Brazil',
        headlineLines: ['Pay like a local', 'in Brazil.'],
        leadLive: 'Scan Pix QR codes in Brazil — no CPF needed.',
        leadFallback: 'Estimate Pix QR payments in Brazil — no CPF needed.',
        firstStep: 'Scan Pix QR',
        thirdStepFallback: 'No CPF needed',
        navAriaLabel: 'Brazil payment guides',
        qrGuideLabel: 'How Pix works',
        faqs: [
            {
                id: 'no-cpf',
                question: 'Can I pay without a CPF?',
                answer: 'Yes. Verify with your passport and a selfie, then add dollars to Peanut.',
            },
            {
                id: 'pix',
                question: 'How do I pay with Pix?',
                answer: 'Scan a Pix QR code or enter a Pix key. Check the amount in reais and confirm.',
            },
            {
                id: 'iof',
                question: 'Does Peanut charge IOF?',
                answer: 'Your balance is in digital dollars. Peanut does not charge IOF: the rate and fees shown before you confirm are the full cost.',
            },
        ],
        footnote: BRAZIL_TAX_DISCLAIMER.en,
    },
    'es-419': {
        ...ARGENTINA_CALCULATOR_COPY['es-419'],
        country: 'Brasil',
        headlineLines: ['Paga como local', 'en Brasil.'],
        leadLive: 'Escanea códigos QR de Pix en Brasil, sin CPF.',
        leadFallback: 'Estima pagos con código QR de Pix en Brasil, sin CPF.',
        firstStep: 'Escanea el QR Pix',
        thirdStepFallback: 'Sin CPF',
        navAriaLabel: 'Guías de pago en Brasil',
        qrGuideLabel: 'Cómo funciona Pix',
        faqs: [
            {
                id: 'no-cpf',
                question: '¿Puedo pagar sin CPF?',
                answer: 'Sí. Verifica tu cuenta con tu pasaporte y una selfie, y agrega dólares a Peanut.',
            },
            {
                id: 'pix',
                question: '¿Cómo pago con Pix?',
                answer: 'Escanea un código QR de Pix o ingresa una clave Pix. Revisa el monto en reales y confirma.',
            },
            {
                id: 'iof',
                question: '¿Peanut cobra IOF?',
                answer: 'Tu saldo está en dólares digitales. Peanut no cobra IOF: la cotización y las comisiones que ves antes de confirmar son el costo total.',
            },
        ],
        footnote: BRAZIL_TAX_DISCLAIMER['es-419'],
    },
    'es-ar': {
        ...ARGENTINA_CALCULATOR_COPY['es-ar'],
        country: 'Brasil',
        headlineLines: ['Pagá como local', 'en Brasil.'],
        leadLive: 'Escaneá códigos QR de Pix en Brasil, sin CPF.',
        leadFallback: 'Estimá pagos con código QR de Pix en Brasil, sin CPF.',
        firstStep: 'Escaneá el QR Pix',
        thirdStepFallback: 'Sin CPF',
        navAriaLabel: 'Guías de pago en Brasil',
        qrGuideLabel: 'Cómo funciona Pix',
        faqs: [
            {
                id: 'no-cpf',
                question: '¿Puedo pagar sin CPF?',
                answer: 'Sí. Verificá tu cuenta con tu pasaporte y una selfie, y cargá dólares en Peanut.',
            },
            {
                id: 'pix',
                question: '¿Cómo pago con Pix?',
                answer: 'Escaneá un código QR de Pix o ingresá una clave Pix. Revisá el monto en reales y confirmá.',
            },
            {
                id: 'iof',
                question: '¿Peanut cobra IOF?',
                answer: 'Tu saldo está en dólares digitales. Peanut no cobra IOF: la cotización y las comisiones que ves antes de confirmar son el costo total.',
            },
        ],
        footnote: BRAZIL_TAX_DISCLAIMER['es-ar'],
    },
    'pt-br': {
        ...ARGENTINA_CALCULATOR_COPY['pt-br'],
        country: 'Brasil',
        headlineLines: ['Pague como local', 'no Brasil.'],
        leadLive: 'Escaneie códigos QR Pix no Brasil — sem precisar de CPF.',
        leadFallback: 'Estime pagamentos via QR Pix no Brasil — sem precisar de CPF.',
        firstStep: 'Escaneie o QR Pix',
        thirdStepFallback: 'Sem CPF',
        navAriaLabel: 'Guias de pagamento no Brasil',
        qrGuideLabel: 'Como funciona o Pix',
        faqs: [
            {
                id: 'no-cpf',
                question: 'Posso pagar sem CPF?',
                answer: 'Sim. Verifique sua conta com passaporte e uma selfie e adicione dólares ao Peanut.',
            },
            {
                id: 'pix',
                question: 'Como pago com Pix?',
                answer: 'Escaneie um código QR Pix ou digite uma chave Pix. Confira o valor em reais e confirme.',
            },
            {
                id: 'iof',
                question: 'O Peanut cobra IOF?',
                answer: 'Seu saldo fica em dólares digitais. O Peanut não cobra IOF: a cotação e as taxas mostradas antes de você confirmar são o custo total.',
            },
        ],
        footnote: BRAZIL_TAX_DISCLAIMER['pt-br'],
    },
}

export const FREELANCER_CALCULATOR_COPY: Record<ToolLocale, FreelancerCalculatorCopy> = {
    en: {
        headlineLines: ['Keep more of your', 'USD salary.'],
        lead: 'Receive US ACH payments in your name with $0 Peanut receive fees, hold digital dollars, or estimate local payouts in ARS, BRL, or EUR.',
        steps: ['US account in your name', '$0 Peanut ACH fee', 'Self-custody USD'],
        corridorAriaLabel: 'Destination currency',
        corridorNotes: {
            ARS: 'Indicative digital dollar to peso conversion in Argentina.',
            BRL: 'Indicative digital dollar to Brazilian real conversion.',
            EUR: 'Indicative digital dollar to euro SEPA bank payout.',
        },
        invoiceInputLabel: 'Monthly US invoice / salary',
        invoiceAriaLabel: 'Monthly salary in USD',
        indicativeRatePrefix: 'Indicative rate: ',
        illustrativeRatePrefix: 'Illustrative rate: ',
        achReceiveNote: 'US ACH receive: $0 Peanut fee',
        youKeepInPeanut: 'You keep in Peanut',
        achFeeBadge: '$0 ACH fee',
        compareToggleLabel: 'Compare against a hypothetical platform fee',
        platformPctFeeLabel: 'Platform % fee (0–5%)',
        flatUsdFeeLabel: 'Flat USD fee ($0–$50)',
        hypotheticalMonthlySaved: 'Hypothetical monthly fee saved',
        over12Months: 'Over 12 months',
        perMonthSuffix: '/mo',
        perYearSuffix: '/yr',
        ctaLabel: 'Get Peanut',
        footerNotABank: NOT_A_BANK_PREFIX.en,
        footerIndicativeRates: 'Rates are indicative. Check the final quote in the app before confirming.',
        navAriaLabel: 'Remote worker payment guides',
        accountsGuideLabel: 'How US & Europe accounts work',
        remoteWorkersGuideLabel: 'Full guide for remote workers',
        getPaidGuideLabel: 'Who can pay into your account',
        faqHeading: 'FAQ.',
        faqs: [
            {
                id: 'us-account-name',
                question: 'Can I receive USD from US clients or platforms like Deel, Upwork, or Gusto?',
                answer: 'Yes. Eligible verified users can open US bank details in their own name and receive USD via ACH or domestic wire from employers, businesses, and payroll platforms with no cap ($0 Peanut receive fee). Payments from another individual are limited to under $4,000 per payment (same-surname family has no cap). Texas residents can only deposit from their own bank account.',
            },
            {
                id: 'fees',
                question: 'What fees does Peanut charge on incoming USD salaries?',
                answer: 'Peanut charges no account opening fee, no monthly fee, and $0 to receive USD via ACH or incoming wire. Your sender or intermediary bank may still charge their own fee. Cross-currency withdrawals include a small spread in the displayed quote, locked before you confirm.',
            },
            {
                id: 'withdrawal-options',
                question: 'How can I spend or withdraw my USD balance?',
                answer: 'You can hold digital dollars in your self-custodial Peanut balance, pay local QR codes in Argentina (Mercado Pago) or Brazil (Pix), or withdraw to a bank account in USD, EUR, GBP, MXN, ARS, or BRL where eligible.',
            },
        ],
        footnote: `${NOT_A_BANK_PREFIX.en} ${BRAZIL_TAX_DISCLAIMER.en}`,
    },
    'es-419': {
        headlineLines: ['Quédate con más de tu', 'salario en USD.'],
        lead: 'Recibe pagos ACH en EE. UU. a tu nombre con $0 de comisión de Peanut, guarda dólares digitales o estima retiros locales en ARS, BRL o EUR.',
        steps: ['Cuenta en EE. UU. a tu nombre', '$0 comisión ACH de Peanut', 'USD en autocustodia'],
        corridorAriaLabel: 'Moneda de destino',
        corridorNotes: {
            ARS: 'Conversión indicativa de dólares digitales a pesos en Argentina.',
            BRL: 'Conversión indicativa de dólares digitales a reales brasileños.',
            EUR: 'Retiro bancario indicativo de dólares digitales a euros por SEPA.',
        },
        invoiceInputLabel: 'Factura o salario mensual en EE. UU.',
        invoiceAriaLabel: 'Salario mensual en USD',
        indicativeRatePrefix: 'Cotización indicativa: ',
        illustrativeRatePrefix: 'Cotización ilustrativa: ',
        achReceiveNote: 'Cobro ACH en EE. UU.: $0 comisión de Peanut',
        youKeepInPeanut: 'Te queda en Peanut',
        achFeeBadge: '$0 comisión ACH',
        compareToggleLabel: 'Comparar con una comisión hipotética de otra plataforma',
        platformPctFeeLabel: 'Comisión % de plataforma (0–5%)',
        flatUsdFeeLabel: 'Comisión fija en USD ($0–$50)',
        hypotheticalMonthlySaved: 'Comisión mensual hipotética ahorrada',
        over12Months: 'En 12 meses',
        perMonthSuffix: '/mes',
        perYearSuffix: '/año',
        ctaLabel: 'Obtener Peanut',
        footerNotABank: NOT_A_BANK_PREFIX['es-419'],
        footerIndicativeRates:
            'Las cotizaciones son indicativas. Revisa la cotización final en la app antes de confirmar.',
        navAriaLabel: 'Guías de pago para trabajadores remotos',
        accountsGuideLabel: 'Cómo funcionan las cuentas de EE. UU. y Europa',
        remoteWorkersGuideLabel: 'Guía completa para trabajadores remotos',
        getPaidGuideLabel: 'Quién puede pagar en tu cuenta',
        faqHeading: 'Preguntas frecuentes.',
        faqs: [
            {
                id: 'us-account-name',
                question: '¿Puedo recibir USD de clientes en EE. UU. o plataformas como Deel, Upwork o Gusto?',
                answer: 'Sí. Los usuarios verificados elegibles pueden abrir datos bancarios en EE. UU. a su nombre y recibir USD por ACH o transferencia doméstica (wire) de empleadores, empresas y plataformas de nómina sin límite ($0 de comisión de Peanut al recibir). Los pagos de otra persona física están limitados a menos de $4,000 por pago (familiares con el mismo apellido no tienen límite). Quienes residen en Texas solo pueden depositar desde su propia cuenta bancaria.',
            },
            {
                id: 'fees',
                question: '¿Qué comisiones cobra Peanut al recibir salarios en USD?',
                answer: 'Peanut no cobra comisión de apertura ni mantenimiento mensual, y cobra $0 por recibir USD vía ACH o transferencia entrante (wire). El remitente o un banco intermediario puede cobrar su propia comisión. Los retiros con cambio de moneda incluyen un pequeño margen en la cotización mostrada antes de confirmar.',
            },
            {
                id: 'withdrawal-options',
                question: '¿Cómo puedo gastar o retirar mi saldo en USD?',
                answer: 'Puedes mantener dólares digitales en tu saldo de autocustodia en Peanut, pagar códigos QR locales en Argentina (Mercado Pago) o Brasil (Pix), o retirar a una cuenta bancaria en USD, EUR, GBP, MXN, ARS o BRL donde esté disponible.',
            },
        ],
        footnote: `${NOT_A_BANK_PREFIX['es-419']} ${BRAZIL_TAX_DISCLAIMER['es-419']}`,
    },
    'es-ar': {
        headlineLines: ['Quedate con más de tu', 'sueldo en USD.'],
        lead: 'Recibí pagos ACH en EE. UU. a tu nombre con $0 de comisión de Peanut, guardá dólares digitales o estimá retiros locales en ARS, BRL o EUR.',
        steps: ['Cuenta en EE. UU. a tu nombre', '$0 comisión ACH de Peanut', 'USD en autocustodia'],
        corridorAriaLabel: 'Moneda de destino',
        corridorNotes: {
            ARS: 'Conversión indicativa de dólares digitales a pesos en Argentina.',
            BRL: 'Conversión indicativa de dólares digitales a reales brasileños.',
            EUR: 'Retiro bancario indicativo de dólares digitales a euros por SEPA.',
        },
        invoiceInputLabel: 'Factura o sueldo mensual en EE. UU.',
        invoiceAriaLabel: 'Sueldo mensual en USD',
        indicativeRatePrefix: 'Cotización indicativa: ',
        illustrativeRatePrefix: 'Cotización ilustrativa: ',
        achReceiveNote: 'Cobro ACH en EE. UU.: $0 comisión de Peanut',
        youKeepInPeanut: 'Te queda en Peanut',
        achFeeBadge: '$0 comisión ACH',
        compareToggleLabel: 'Compará con una comisión hipotética de otra plataforma',
        platformPctFeeLabel: 'Comisión % de plataforma (0–5%)',
        flatUsdFeeLabel: 'Comisión fija en USD ($0–$50)',
        hypotheticalMonthlySaved: 'Comisión mensual hipotética ahorrada',
        over12Months: 'En 12 meses',
        perMonthSuffix: '/mes',
        perYearSuffix: '/año',
        ctaLabel: 'Descargar Peanut',
        footerNotABank: NOT_A_BANK_PREFIX['es-ar'],
        footerIndicativeRates:
            'Las cotizaciones son indicativas. Revisá la cotización final en la app antes de confirmar.',
        navAriaLabel: 'Guías de pago para trabajadores remotos',
        accountsGuideLabel: 'Cómo funcionan las cuentas de EE. UU. y Europa',
        remoteWorkersGuideLabel: 'Guía completa para trabajadores remotos',
        getPaidGuideLabel: 'Quién puede pagar en tu cuenta',
        faqHeading: 'Preguntas frecuentes.',
        faqs: [
            {
                id: 'us-account-name',
                question: '¿Puedo recibir USD de clientes en EE. UU. o plataformas como Deel, Upwork o Gusto?',
                answer: 'Sí. Los usuarios verificados elegibles pueden abrir datos bancarios en EE. UU. a su nombre y recibir USD por ACH o transferencia doméstica (wire) de empleadores, empresas y plataformas de nómina sin tope ($0 de comisión de Peanut al recibir). Los pagos de otra persona física están limitados a menos de $4,000 por pago (familiares con el mismo apellido no tienen tope). Quienes residen en Texas solo pueden depositar desde su propia cuenta bancaria.',
            },
            {
                id: 'fees',
                question: '¿Qué comisiones cobra Peanut al recibir sueldos en USD?',
                answer: 'Peanut no cobra comisión de apertura ni mantenimiento mensual, y cobra $0 por recibir USD vía ACH o transferencia entrante (wire). El remitente o un banco intermediario puede cobrar su propia comisión. Los retiros con cambio de moneda incluyen un pequeño margen en la cotización mostrada antes de confirmar.',
            },
            {
                id: 'withdrawal-options',
                question: '¿Cómo puedo gastar o retirar mi saldo en USD?',
                answer: 'Podés mantener dólares digitales en tu saldo de autocustodia en Peanut, pagar códigos QR locales en Argentina (Mercado Pago) o Brasil (Pix), o retirar a una cuenta bancaria en USD, EUR, GBP, MXN, ARS o BRL donde esté disponible.',
            },
        ],
        footnote: `${NOT_A_BANK_PREFIX['es-ar']} ${BRAZIL_TAX_DISCLAIMER['es-ar']}`,
    },
    'pt-br': {
        headlineLines: ['Fique com mais do seu', 'salário em USD.'],
        lead: 'Receba pagamentos ACH nos EUA no seu nome com taxa zero do Peanut, mantenha dólares digitais ou estime saques locais em ARS, BRL ou EUR.',
        steps: ['Conta nos EUA no seu nome', 'Taxa $0 ACH do Peanut', 'USD em autocustódia'],
        corridorAriaLabel: 'Moeda de destino',
        corridorNotes: {
            ARS: 'Conversão indicativa de dólares digitais para pesos na Argentina.',
            BRL: 'Conversão indicativa de dólares digitais para reais brasileiros.',
            EUR: 'Saque bancário indicativo de dólares digitais para euros via SEPA.',
        },
        invoiceInputLabel: 'Invoice ou salário mensal nos EUA',
        invoiceAriaLabel: 'Salário mensal em USD',
        indicativeRatePrefix: 'Cotação indicativa: ',
        illustrativeRatePrefix: 'Cotação ilustrativa: ',
        achReceiveNote: 'Recebimento ACH nos EUA: taxa $0 do Peanut',
        youKeepInPeanut: 'Você mantém no Peanut',
        achFeeBadge: 'Taxa $0 ACH',
        compareToggleLabel: 'Comparar com uma taxa hipotética de outra plataforma',
        platformPctFeeLabel: 'Taxa % da plataforma (0–5%)',
        flatUsdFeeLabel: 'Taxa fixa em USD ($0–$50)',
        hypotheticalMonthlySaved: 'Economia hipotética mensal em taxas',
        over12Months: 'Em 12 meses',
        perMonthSuffix: '/mês',
        perYearSuffix: '/ano',
        ctaLabel: 'Baixar Peanut',
        footerNotABank: NOT_A_BANK_PREFIX['pt-br'],
        footerIndicativeRates: 'As cotações são indicativas. Confira a cotação final no app antes de confirmar.',
        navAriaLabel: 'Guias de pagamento para trabalhadores remotos',
        accountsGuideLabel: 'Como funcionam as contas dos EUA e Europa',
        remoteWorkersGuideLabel: 'Guia completo para trabalhadores remotos',
        getPaidGuideLabel: 'Quem pode pagar na sua conta',
        faqHeading: 'Perguntas frequentes.',
        faqs: [
            {
                id: 'us-account-name',
                question: 'Posso receber USD de clientes nos EUA ou plataformas como Deel, Upwork ou Gusto?',
                answer: 'Sim. Usuários verificados elegíveis podem abrir dados bancários nos EUA no próprio nome e receber USD via ACH ou transferência doméstica (wire) de empregadores, empresas e plataformas de pagamento sem limite (taxa $0 do Peanut ao receber). Pagamentos de outra pessoa física são limitados a menos de $4,000 por pagamento (familiares com o mesmo sobrenome não têm limite). Residentes do Texas só podem depositar a partir da própria conta bancária.',
            },
            {
                id: 'fees',
                question: 'Quais taxas o Peanut cobra ao receber salários em USD?',
                answer: 'O Peanut não cobra taxa de abertura nem mensalidade, e cobra $0 para receber USD via ACH ou transferência recebida (wire). O remetente ou banco intermediário ainda pode cobrar sua própria tarifa. Saques com conversão de moeda incluem um pequeno spread na cotação exibida antes de confirmar.',
            },
            {
                id: 'withdrawal-options',
                question: 'Como posso gastar ou sacar meu saldo em USD?',
                answer: 'Você pode manter dólares digitais no seu saldo em autocustódia no Peanut, pagar códigos QR locais na Argentina (Mercado Pago) ou no Brasil (Pix), ou sacar para uma conta bancária em USD, EUR, GBP, MXN, ARS ou BRL onde disponível.',
            },
        ],
        footnote: `${NOT_A_BANK_PREFIX['pt-br']} ${BRAZIL_TAX_DISCLAIMER['pt-br']}`,
    },
}
