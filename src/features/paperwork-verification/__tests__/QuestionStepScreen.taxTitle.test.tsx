jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/app/actions/kyc-paperwork-verification', () => ({
    getKycQuestions: jest.fn(),
    saveKycAnswers: jest.fn(),
    searchKycPlaces: jest.fn(),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => null,
    useAuth: () => ({ user: { user: { username: 'tester' } }, fetchUser: jest.fn() }),
}))
jest.mock('@/components/Setup/components/SetupLanguageSwitcher', () => ({ SetupLanguageSwitcher: () => null }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import type {
    PaperworkVerificationField,
    PaperworkVerificationStep,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import { deepMerge } from '@/i18n/app/messages'
import en from '@/i18n/app/messages/en.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import { QuestionStepScreen } from '../components/QuestionStepScreen'

const CATALOGS = { en, 'pt-BR': deepMerge(en, ptBR as never) }

const taxField = (format: PaperworkVerificationField['format'], value: string | null = null) =>
    ({
        key: 'taxId',
        kind: 'taxId',
        required: true,
        format,
        value,
        ...(value ? { masked: true } : {}),
    }) as PaperworkVerificationField

const step = (id: 'tax' | 'cpfRecord', field: PaperworkVerificationField): PaperworkVerificationStep => ({
    id,
    features: ['local'],
    answered: false,
    fields: [field],
})

const renderStep = (s: PaperworkVerificationStep, locale: keyof typeof CATALOGS = 'en') =>
    render(
        <NextIntlClientProvider locale={locale} messages={CATALOGS[locale] as never} timeZone="UTC">
            <QuestionStepScreen steps={[s]} residence="BR" onSubmitted={jest.fn()} />
        </NextIntlClientProvider>
    )

const visibleLabel = (text: string) => screen.queryByText(text, { selector: 'label' })

describe('tax step title and field label', () => {
    it.each([
        ['en', 'What’s your CPF?'],
        ['pt-BR', 'Qual é o seu CPF?'],
    ] as const)('a CPF is named in the title, with no line under it and no visible label (%s)', (locale, title) => {
        renderStep(step('tax', taxField('cpf')), locale)
        expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
        expect(
            screen.queryByText(CATALOGS[locale].kyc.paperworkVerification.tax.description.other)
        ).not.toBeInTheDocument()
        expect(screen.getByRole('heading', { name: title }).nextElementSibling).toBeNull()
        expect(visibleLabel('CPF')).not.toBeInTheDocument()
        // the input keeps "CPF" as its accessible name
        expect(screen.getByRole('textbox', { name: 'CPF' })).toBe(screen.getByTestId('verify-input-taxId'))
    })

    it('a saved CPF behind "Change the number" keeps its accessible name', () => {
        renderStep(step('tax', taxField('cpf', '•••• 7735')))
        expect(screen.getByTestId('verify-tax-replace')).toBeInTheDocument()
        expect(visibleLabel('CPF')).not.toBeInTheDocument()
        expect(screen.getByRole('textbox', { name: 'CPF' })).toHaveAttribute('readonly')
    })

    it('a Social Security number keeps its title and its visible label', () => {
        renderStep(step('tax', taxField('ssn')))
        expect(screen.getByRole('heading', { name: 'What’s your Social Security number?' })).toBeInTheDocument()
        expect(screen.getByText('US accounts and cards need it.')).toBeInTheDocument()
        expect(visibleLabel('Social Security number')).toBeInTheDocument()
        expect(screen.getByRole('textbox', { name: 'Social Security number' })).toBeInTheDocument()
    })

    it('a CUIT keeps the tax number title and its visible label', () => {
        renderStep(step('tax', taxField('cuit')))
        expect(screen.getByRole('heading', { name: 'What’s your tax number?' })).toBeInTheDocument()
        expect(screen.getByText('The tax number from your country of residence.')).toBeInTheDocument()
        expect(visibleLabel('CUIT, CUIL or DNI')).toBeInTheDocument()
    })

    it("the CPF record step keeps its own title and the field's visible label", () => {
        renderStep(step('cpfRecord', taxField('cpf')))
        expect(screen.getByRole('heading', { name: 'CPF status at Receita Federal' })).toBeInTheDocument()
        expect(visibleLabel('CPF')).toBeInTheDocument()
    })
})
