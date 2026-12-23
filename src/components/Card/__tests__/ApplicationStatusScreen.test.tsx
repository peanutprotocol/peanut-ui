/**
 * ApplicationStatusScreen — rejected-card copy contract.
 *
 * The rejected variant must (1) surface the specific, vetted reason from the
 * capability read-model when present (e.g. "…available in your state yet."),
 * (2) always reassure the user that the rest of Peanut still works, and
 * (3) keep the Contact-support path. The reason line is optional — older
 * rejections without a persisted reason fall back to the body alone.
 */
import React from 'react'
import { render as rtlRender, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import ApplicationStatusScreen from '@/components/Card/ApplicationStatusScreen'

const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: IntlWrapper })

// NavHeader reads useAuth; stub it so the presentational screen renders alone.
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { accounts: [] }, fetchUser: jest.fn() }),
}))
// PeanutMascot loads lottie-web, which needs a canvas jsdom does not have.
jest.mock('@/components/Global/PeanutMascot', () => ({
    __esModule: true,
    default: ({ pose, alt }: { pose: string; alt?: string }) => (
        <div data-testid="peanut-mascot" data-pose={pose} aria-label={alt} />
    ),
}))
// next/image → plain img so jsdom doesn't choke on the optimizer.
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => <img alt={String(props.alt ?? '')} />,
}))

const REASSURANCE = en.card.status.rejectedBody

describe('ApplicationStatusScreen — creating card', () => {
    it('shows progress without offering a duplicate application', () => {
        render(<ApplicationStatusScreen variant="creating-card" />)
        expect(screen.getByRole('heading', { name: en.card.status.creatingCardTitle })).toBeInTheDocument()
        expect(screen.getByText(en.card.status.creatingCardBody)).toBeInTheDocument()
        expect(screen.queryByText(en.card.page.issueFailed)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /get card/i })).not.toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — rejected', () => {
    it('renders the specific reason above the reassurance body', () => {
        render(
            <ApplicationStatusScreen
                variant="rejected"
                reasonMessage="Peanut cards aren't available in your state yet."
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByText(en.card.status.rejectedTitle)).toBeInTheDocument()
        const reason = screen.getByText("Peanut cards aren't available in your state yet.")
        const body = screen.getByText(REASSURANCE)
        // Contract: the specific reason renders ABOVE the reassurance body.
        expect(reason.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        // Both paragraphs live in the same copy block (reason + body).
        expect(body.parentElement?.querySelectorAll('p')).toHaveLength(2)
    })

    it('falls back to the reassurance body alone when no reason is provided', () => {
        render(<ApplicationStatusScreen variant="rejected" onContactSupport={jest.fn()} />)
        const body = screen.getByText(REASSURANCE)
        expect(body).toBeInTheDocument()
        // No phantom reason paragraph — the copy block holds only the body <p>.
        expect(body.parentElement?.querySelectorAll('p')).toHaveLength(1)
    })

    it('keeps the Contact support action', () => {
        const onContactSupport = jest.fn()
        render(<ApplicationStatusScreen variant="rejected" onContactSupport={onContactSupport} />)
        fireEvent.click(screen.getByText('Contact support'))
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })
})

describe('ApplicationStatusScreen — geo-blocked', () => {
    it('renders regional availability without promising access to every other feature', () => {
        render(<ApplicationStatusScreen variant="geo-blocked" />)
        expect(screen.getByText("Cards aren't available in this region yet")).toBeInTheDocument()
        expect(
            screen.getByText(/Card availability depends on where you live.*other features available to you/)
        ).toBeInTheDocument()
    })

    it('never renders a Contact-support CTA — regulation is not a support case', () => {
        // Even if a caller wires the handler, geo-blocked must not show the
        // CTA: support cannot override Rain's prohibited-issuance list, so the
        // button would be a dead end by design. Guards SUPPORT_VARIANTS drift.
        render(<ApplicationStatusScreen variant="geo-blocked" onContactSupport={jest.fn()} />)
        expect(screen.queryByText('Contact support')).not.toBeInTheDocument()
    })

    it('links the Prohibited Activities Policy — the one compliant place the country list is published', () => {
        render(<ApplicationStatusScreen variant="geo-blocked" />)
        const link = screen.getByRole('link', { name: 'See which regions are restricted' })
        expect(link).toHaveAttribute('href', 'https://peanut.me/en/card-prohibited-activities')
        expect(link).toHaveAttribute('target', '_blank')
    })

    it('does not show the policy link on other variants', () => {
        render(<ApplicationStatusScreen variant="rejected" onContactSupport={jest.fn()} />)
        expect(screen.queryByText('See which regions are restricted')).not.toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — proof-of-address upload CTA', () => {
    it('renders the upload CTA as primary when the rail carries a PoA action', () => {
        const onUpload = jest.fn()
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonMessage="We need a valid proof of address document."
                onContactSupport={jest.fn()}
                onUploadProofOfAddress={onUpload}
            />
        )
        fireEvent.click(screen.getByText('Upload proof of address'))
        expect(onUpload).toHaveBeenCalledTimes(1)
        // Contact support stays available as the fallback path.
        expect(screen.getByText('Contact support')).toBeInTheDocument()
    })

    it('renders the upload CTA on the rejected variant too (denied + fixable PoA)', () => {
        render(
            <ApplicationStatusScreen
                variant="rejected"
                onContactSupport={jest.fn()}
                onUploadProofOfAddress={jest.fn()}
            />
        )
        expect(screen.getByText('Upload proof of address')).toBeInTheDocument()
    })

    it('omits the upload CTA when no PoA action exists', () => {
        render(<ApplicationStatusScreen variant="requires-info" onContactSupport={jest.fn()} />)
        expect(screen.queryByText('Upload proof of address')).not.toBeInTheDocument()
    })

    it('never renders the upload CTA on non-support variants', () => {
        render(<ApplicationStatusScreen variant="pending" onUploadProofOfAddress={jest.fn()} />)
        expect(screen.queryByText('Upload proof of address')).not.toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — identity-document upload CTA (TASK-21687)', () => {
    it('renders the identity upload CTA as primary when the rail carries a rain-hosted action', () => {
        const onUpload = jest.fn()
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonMessage="We couldn't verify the identity documents on your card application."
                onContactSupport={jest.fn()}
                onUploadIdentity={onUpload}
            />
        )
        fireEvent.click(screen.getByText('Upload identity documents'))
        expect(onUpload).toHaveBeenCalledTimes(1)
        // Contact support stays available as the fallback path.
        expect(screen.getByText('Contact support')).toBeInTheDocument()
    })

    it('renders the identity upload CTA on the rejected variant too', () => {
        render(<ApplicationStatusScreen variant="rejected" onContactSupport={jest.fn()} onUploadIdentity={jest.fn()} />)
        expect(screen.getByText('Upload identity documents')).toBeInTheDocument()
    })

    it('omits the identity upload CTA when no rain-hosted action exists', () => {
        render(<ApplicationStatusScreen variant="requires-info" onContactSupport={jest.fn()} />)
        expect(screen.queryByText('Upload identity documents')).not.toBeInTheDocument()
    })

    it('never renders the identity upload CTA on non-support variants', () => {
        render(<ApplicationStatusScreen variant="pending" onUploadIdentity={jest.fn()} />)
        expect(screen.queryByText('Upload identity documents')).not.toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — pending', () => {
    // The pending variant carries no CTA of its own, so its back button is the
    // screen's ONLY control. A caller that omits onPrev leaves the user with a
    // spinner and nothing to tap — the "app froze after verification" report.
    it('wires onPrev to the back button', () => {
        const onPrev = jest.fn()
        render(<ApplicationStatusScreen variant="pending" onPrev={onPrev} />)
        fireEvent.click(screen.getByTestId('nav-back'))
        expect(onPrev).toHaveBeenCalledTimes(1)
    })
})

// TASK-24764: work on the account holds the card and nothing re-applies by itself. The screen says so,
// promises neither progress nor an automatic setup, and always gives the person something to do.
describe('ApplicationStatusScreen — setup hold', () => {
    const status = en.card.status
    const VERIFY_IDENTITY = en.home.gettingStarted.verifyIdentity
    const CONTINUE = en.common.continue
    const SUPPORT = en.common.contactSupport
    const offered = () =>
        screen
            .queryAllByRole('button')
            .map((button) => button.textContent?.trim())
            .filter((label) => label && label !== SUPPORT)
    const gate = (value: 'start' | 'resume' | 'wait' | null) => ({ gate: value, open: jest.fn() })

    it('states the hold without a spinner or a promise, and keeps the way back', () => {
        const onPrev = jest.fn()
        render(<ApplicationStatusScreen variant="setup-hold" onContactSupport={jest.fn()} onPrev={onPrev} />)
        expect(screen.getByRole('heading', { name: status.setupHoldTitle })).toBeInTheDocument()
        expect(screen.queryByRole('status')).not.toBeInTheDocument()
        // the hold is about the person's account: no playful peanut on it
        expect(screen.queryByTestId('peanut-mascot')).not.toBeInTheDocument()
        expect(screen.queryByText(status.pendingIdentityBody)).not.toBeInTheDocument()
        fireEvent.click(screen.getByTestId('nav-back'))
        expect(onPrev).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['start', VERIFY_IDENTITY],
        ['resume', CONTINUE],
    ] as const)('an ID check restart the person can %s offers it', (value, label) => {
        const idCheck = gate(value)
        render(
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason="identity-restart"
                idCheck={idCheck}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByText(status.setupHoldIdCheckBody)).toBeInTheDocument()
        expect(offered()).toEqual([label])
        expect(screen.getByRole('button', { name: label })).toHaveClass('btn-primary')
        fireEvent.click(screen.getByRole('button', { name: label }))
        expect(idCheck.open).toHaveBeenCalledTimes(1)
        expect(screen.getByRole('button', { name: SUPPORT })).toHaveClass('btn-secondary')
    })

    // the restart's new check is sent: it is in review, so the screen asks the person to come back
    it('an ID check restart whose check is sent reads as a review, with support as the primary button', () => {
        render(
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason="identity-restart"
                idCheck={gate('wait')}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByText(status.setupHoldReviewBody)).toBeInTheDocument()
        expect(screen.queryByText(status.setupHoldIdCheckBody)).not.toBeInTheDocument()
        expect(offered()).toEqual([])
        expect(screen.getByRole('button', { name: SUPPORT })).toHaveClass('btn-primary')
    })

    // the identity still reads verified in the restart's grace window: nothing to start, so support
    it('an ID check restart the gate cannot start is a support case', () => {
        render(
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason="identity-restart"
                idCheck={gate(null)}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByText(status.setupHoldSupportBody)).toBeInTheDocument()
        expect(screen.queryByText(status.setupHoldIdCheckBody)).not.toBeInTheDocument()
        expect(offered()).toEqual([])
    })

    // support is the only button in a review, so it is the primary one
    it('a review asks the person to come back, with support as the primary button', () => {
        render(
            <ApplicationStatusScreen
                variant="setup-hold"
                holdReason="in-review"
                idCheck={gate('start')}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByText(status.setupHoldReviewBody)).toBeInTheDocument()
        expect(offered()).toEqual([])
        expect(screen.getByRole('button', { name: SUPPORT })).toHaveClass('btn-primary')
    })

    it.each(['sent-back', 'residence-change', 'unknown', undefined] as const)(
        'the hold %s sends the person to support, as the primary button',
        (holdReason) => {
            const onContactSupport = jest.fn()
            render(
                <ApplicationStatusScreen
                    variant="setup-hold"
                    holdReason={holdReason}
                    idCheck={gate('start')}
                    onContactSupport={onContactSupport}
                />
            )
            expect(screen.getByText(status.setupHoldSupportBody)).toBeInTheDocument()
            expect(offered()).toEqual([])
            expect(screen.getByRole('button', { name: SUPPORT })).toHaveClass('btn-primary')
            fireEvent.click(screen.getByRole('button', { name: SUPPORT }))
            expect(onContactSupport).toHaveBeenCalledTimes(1)
        }
    )
})

describe('ApplicationStatusScreen — upload error', () => {
    it('renders the inline error under the upload CTA', () => {
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                onContactSupport={jest.fn()}
                onUploadProofOfAddress={jest.fn()}
                uploadError="Could not start the upload. Please try again."
            />
        )
        expect(screen.getByText('Could not start the upload. Please try again.')).toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — card partner review', () => {
    it('maps card_needs_review to its localized reason key', () => {
        expect(reasonCodeKey('card_needs_review')).toBe('reasons.card_needs_review')
    })

    it('uses the mapped review copy instead of different backend prose and keeps support clickable', () => {
        const onContactSupport = jest.fn()
        const backendReason = 'Internal partner escalation: please wait for an operator.'
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonCode="card_needs_review"
                reasonMessage={backendReason}
                onContactSupport={onContactSupport}
            />
        )
        expect(screen.getByText('Our card partner needs to check a few more details.')).toBeInTheDocument()
        expect(screen.queryByText(backendReason)).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('Contact support'))
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })
})

const informationAction = (kind: 'taxId' | 'birthDate') => ({
    key: kind,
    kind,
    label: kind === 'taxId' ? en.card.provideTaxId : en.card.provideBirthDate,
    onClick: jest.fn(),
})

describe('ApplicationStatusScreen — requires-info body follows the self-serve step', () => {
    const status = en.card.status

    it.each([
        [informationAction('taxId'), status.requiresInfoTaxIdBody],
        [informationAction('birthDate'), status.requiresInfoBirthDateBody],
    ])('names the requested detail instead of sending the user to support', (information, body) => {
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                informationActions={[information]}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByText(body)).toBeInTheDocument()
        expect(screen.queryByText(status.requiresInfoBody)).not.toBeInTheDocument()
        expect(screen.getByText(en.common.contactSupport)).toBeInTheDocument()
    })

    it.each([
        [{ onUploadProofOfAddress: jest.fn() }, status.requiresInfoProofOfAddressBody],
        [{ onUploadIdentity: jest.fn() }, status.requiresInfoIdentityBody],
    ])('names the requested upload', (upload, body) => {
        render(<ApplicationStatusScreen variant="requires-info" {...upload} onContactSupport={jest.fn()} />)
        expect(screen.getByText(body)).toBeInTheDocument()
    })

    it('keeps the support line only when there is nothing to do on screen', () => {
        render(<ApplicationStatusScreen variant="requires-info" onContactSupport={jest.fn()} />)
        expect(screen.getByText(status.requiresInfoBody)).toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — one self-serve action at a time', () => {
    const status = en.card.status
    const offered = () =>
        screen.queryAllByRole('button').filter((button) => !/back|contact support/i.test(button.textContent ?? ''))

    it.each([
        [
            'proof of address',
            { onUploadProofOfAddress: jest.fn(), onUploadIdentity: jest.fn() },
            en.card.uploadProofOfAddress,
            status.requiresInfoProofOfAddressBody,
        ],
        [
            'identity documents',
            { onUploadIdentity: jest.fn() },
            en.card.uploadIdentityDocuments,
            status.requiresInfoIdentityBody,
        ],
        ['the first detail', {}, en.card.provideTaxId, status.requiresInfoTaxIdBody],
    ])('offers only %s and describes that step', (_label, uploads, button, body) => {
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                {...uploads}
                informationActions={[informationAction('taxId'), informationAction('birthDate')]}
                onContactSupport={jest.fn()}
            />
        )
        expect(offered().map((node) => node.textContent?.trim())).toEqual([button])
        expect(screen.getByRole('button', { name: button })).toHaveClass('btn-primary')
        expect(screen.getByText(body)).toBeInTheDocument()
        expect(screen.getByText(en.common.contactSupport)).toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — verified-name support refusal', () => {
    it('shows the localized guidance and contact-support CTA without offering application retry', () => {
        const onContactSupport = jest.fn()
        render(
            <ApplicationStatusScreen
                variant="requires-support"
                reasonCode="verified-name-missing"
                onContactSupport={onContactSupport}
            />
        )
        expect(screen.getByText(en.common.contactSupport)).toBeInTheDocument()
        fireEvent.click(screen.getByText(en.common.contactSupport))
        expect(onContactSupport).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('button', { name: /apply|try again|retry/i })).not.toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — a collected proof of address', () => {
    const SUPPORT_BODY = en.card.status.requiresInfoBody

    it.each([
        'proof_of_address_received',
        'proof_of_address_review',
        'identity_verification_received',
        'identity_verification_review',
    ])('while it waits (%s), the screen says there is nothing to do', (reasonCode) => {
        render(<ApplicationStatusScreen variant="requires-info" reasonCode={reasonCode} onContactSupport={jest.fn()} />)
        expect(screen.getByText(en.identity.reasons[reasonCode as 'proof_of_address_review'])).toBeInTheDocument()
        expect(screen.getByText(en.card.status.requiresInfoWaitBody)).toBeInTheDocument()
        expect(screen.queryByText(SUPPORT_BODY)).not.toBeInTheDocument()
    })

    it('the received state does not claim the partner is reviewing it yet', () => {
        expect(en.identity.reasons.proof_of_address_received).not.toMatch(/review/i)
        expect(en.identity.reasons.identity_verification_received).not.toMatch(/review/i)
    })

    it('other variants keep their own body even with an upload button', () => {
        render(
            <ApplicationStatusScreen
                variant="rejected"
                onContactSupport={jest.fn()}
                onUploadProofOfAddress={jest.fn()}
            />
        )
        expect(screen.getByText(REASSURANCE)).toBeInTheDocument()
    })
})

describe('ApplicationStatusScreen — rainHosted remediation kinds and settle window (TASK-26087)', () => {
    it.each([
        [
            'proofOfAddress',
            'proof_of_address',
            en.kyc.documentRequest.title,
            en.identity.reasons.proof_of_address,
            en.card.status.requiresInfoProofOfAddressBody,
            en.card.uploadProofOfAddress,
        ],
        [
            'identity',
            undefined,
            en.kyc.documentRequest.title,
            undefined,
            en.card.status.requiresInfoIdentityBody,
            en.card.uploadIdentityDocuments,
        ],
        [
            'additionalInfo',
            'additional_information',
            en.card.status.requiresInfoTitle,
            en.identity.reasons.additional_information,
            en.card.status.requiresInfoAdditionalInfoBody,
            en.common.continue,
        ],
        [
            'tos',
            'tos_not_accepted',
            en.card.terms.title,
            en.identity.reasons.tos_not_accepted,
            en.card.status.requiresInfoTosBody,
            en.common.continue,
        ],
    ] as const)('renders %s with its title, reason, body, and CTA', (kind, reasonCode, title, reason, body, cta) => {
        const onStart = jest.fn()
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonCode={reasonCode}
                rainHosted={{ kind, onStart }}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
        if (reason) expect(screen.getByText(reason)).toBeInTheDocument()
        expect(screen.getByText(body)).toBeInTheDocument()
        const button = screen.getByRole('button', { name: cta })
        expect(button).toBeEnabled()
        fireEvent.click(button)
        expect(onStart).toHaveBeenCalledTimes(1)
    })

    it('renders the badge icon and international legal document links on tos prompt before Continue', () => {
        const { container } = render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonCode="tos_not_accepted"
                rainHosted={{ kind: 'tos', onStart: jest.fn() }}
                isUsCardResident={false}
                onContactSupport={jest.fn()}
            />
        )
        expect(container.querySelector('.lucide-shield-check')).toBeInTheDocument()
        expect(container.querySelector('.lucide-contact-round')).not.toBeInTheDocument()
        expect(screen.getByTestId('card-terms-card')).toBeInTheDocument()
        expect(screen.getByTestId('provider-help')).toHaveAttribute('data-provider', 'third-national')

        const intlTerms = screen.getByRole('link', { name: en.profile.about.policies.cardTermsInternational })
        expect(intlTerms).toHaveAttribute('href', 'https://peanut.me/en/card-terms-international')
        expect(intlTerms).toHaveAttribute('target', '_blank')
        expect(intlTerms).toHaveAttribute('rel', 'noopener noreferrer')

        const esign = screen.getByRole('link', { name: en.profile.about.policies.cardEsign })
        expect(esign).toHaveAttribute('href', 'https://peanut.me/en/card-esign')
        expect(esign).toHaveAttribute('target', '_blank')

        const issuerPrivacy = screen.getByRole('link', { name: 'Nimbus LLC d/b/a Third National Privacy Policy' })
        expect(issuerPrivacy).toHaveAttribute('href', 'https://legal.raincards.xyz/legal/privacy-policy')
        expect(issuerPrivacy).toHaveAttribute('target', '_blank')

        expect(screen.queryByRole('link', { name: en.profile.about.policies.cardPrivacy })).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.common.continue })).toBeInTheDocument()
    })

    it('links US card terms and Account Opening Privacy Notice when isUsCardResident is true', () => {
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonCode="tos_not_accepted"
                rainHosted={{ kind: 'tos', onStart: jest.fn() }}
                isUsCardResident={true}
                onContactSupport={jest.fn()}
            />
        )
        const usTerms = screen.getByRole('link', { name: en.profile.about.policies.cardTermsUs })
        expect(usTerms).toHaveAttribute('href', 'https://peanut.me/en/card-terms-us')
        expect(usTerms).toHaveAttribute('target', '_blank')

        expect(screen.getByRole('link', { name: 'Nimbus LLC d/b/a Third National Privacy Policy' })).toHaveAttribute(
            'href',
            'https://legal.raincards.xyz/legal/privacy-policy'
        )
        const accountPrivacy = screen.getByRole('link', { name: en.profile.about.policies.cardPrivacy })
        expect(accountPrivacy).toHaveAttribute('href', 'https://peanut.me/en/card-privacy')
        expect(accountPrivacy).toHaveAttribute('target', '_blank')
    })

    it('shows the checking notice and disables the CTA while settling after return', () => {
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonCode="proof_of_address"
                rainHosted={{ kind: 'proofOfAddress', onStart: jest.fn(), isSettling: true }}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByTestId('hosted-settling')).toHaveTextContent(en.kyc.hostedPrep.checking)
        expect(screen.queryByTestId('hosted-still-pending')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: new RegExp(en.card.uploadProofOfAddress) })).toBeDisabled()
    })

    it('shows the still-pending notice and keeps the CTA enabled after the settle window ends', () => {
        const onStart = jest.fn()
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                reasonCode="additional_information"
                rainHosted={{ kind: 'additionalInfo', onStart, stillPendingAfterReturn: true }}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByTestId('hosted-still-pending')).toHaveTextContent(en.card.status.hostedStillPending)
        expect(screen.queryByTestId('hosted-settling')).not.toBeInTheDocument()
        const button = screen.getByRole('button', { name: en.common.continue })
        expect(button).toBeEnabled()
        fireEvent.click(button)
        expect(onStart).toHaveBeenCalledTimes(1)
    })

    it('disables the CTA while starting the hosted handoff', () => {
        render(
            <ApplicationStatusScreen
                variant="requires-info"
                rainHosted={{ kind: 'tos', onStart: jest.fn(), isStarting: true }}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByRole('button', { name: new RegExp(en.common.continue) })).toBeDisabled()
    })
})
