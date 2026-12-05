import type { CapabilityRoute, FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { CRYPTO_ADD_MONEY_PATH, workingAddMoneyRoute } from '../workingRoute'

const ON: FeatureReportEntry = { state: 'on' }
const READY: FeatureReportEntry = { state: 'ready' }
const REFUSED: FeatureReportEntry = { state: 'refused', reason: 'provider_rejected' }
const NOT_HERE: FeatureReportEntry = { state: 'refused', reason: 'local_residence_unsupported', offered: false }

const reportWithLocal = (local: Record<string, FeatureReportEntry>): FeatureReport => ({
    qr: ON,
    card: READY,
    bank: { ...REFUSED, accounts: { USD: REFUSED, EUR: REFUSED } },
    local: { ...READY, accounts: { ARS: NOT_HERE, BRL: NOT_HERE, ...local } },
})

const pixDepositRoute = (state: CapabilityRoute['state']): CapabilityRoute => ({
    operation: 'deposit',
    method: 'PIX_BR',
    provider: 'avenia',
    state,
    candidates: [],
})

describe('workingAddMoneyRoute', () => {
    it('picks ARS for an Argentine resident whose ARS rail is enabled', () => {
        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ ARS: ON }),
                residenceIso2s: ['AR'],
            })
        ).toEqual({
            kind: 'ars',
            href: '/add-money/argentina/manteca',
        })
    })

    it('falls back to crypto when ARS is not enabled yet or is the excluded currency itself', () => {
        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ ARS: READY }),
                residenceIso2s: ['AR'],
            })
        ).toEqual({ kind: 'crypto', href: CRYPTO_ADD_MONEY_PATH })

        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ ARS: ON }),
                residenceIso2s: ['AR'],
                excludeCurrency: 'ARS',
            })
        ).toEqual({ kind: 'crypto', href: CRYPTO_ADD_MONEY_PATH })
    })

    it('picks Pix when the Pix deposit route is ready and BRL is not excluded', () => {
        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({}),
                routes: [pixDepositRoute('ready')],
                residenceIso2s: ['BR'],
            })
        ).toEqual({ kind: 'pix', href: '/add-money/pix' })
    })

    it('falls back to crypto when Pix is paused, pending, refused, or excluded', () => {
        for (const state of ['paused', 'pending', 'action_required', 'refused'] as const) {
            expect(
                workingAddMoneyRoute({
                    report: reportWithLocal({ BRL: ON }),
                    routes: [pixDepositRoute(state)],
                    residenceIso2s: ['BR'],
                })
            ).toEqual({ kind: 'crypto', href: CRYPTO_ADD_MONEY_PATH })
        }

        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ BRL: ON }),
                routes: [pixDepositRoute('ready')],
                residenceIso2s: ['BR'],
                excludeCurrency: 'BRL',
            })
        ).toEqual({ kind: 'crypto', href: CRYPTO_ADD_MONEY_PATH })
    })

    it('picks crypto for users without an enabled local rail and preserves returnTo when passed', () => {
        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({}),
                residenceIso2s: ['ES'],
                returnTo: '/home',
            })
        ).toEqual({ kind: 'crypto', href: '/add-money/crypto?returnTo=%2Fhome' })
    })

    it('skips ARS during a Manteca outage and picks Pix (if ready) or crypto instead', () => {
        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ ARS: ON }),
                residenceIso2s: ['AR'],
                disabledMantecaCurrencies: ['ARS'],
            })
        ).toEqual({ kind: 'crypto', href: CRYPTO_ADD_MONEY_PATH })

        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ ARS: ON }),
                routes: [pixDepositRoute('ready')],
                residenceIso2s: ['AR', 'BR'],
                disabledMantecaCurrencies: ['ARS'],
            })
        ).toEqual({ kind: 'pix', href: '/add-money/pix' })
    })

    it('skips Manteca BRL fallback when BRL is disabled, while keeping ready Avenia Pix', () => {
        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ BRL: ON }),
                residenceIso2s: ['BR'],
                disabledMantecaCurrencies: ['BRL'],
            })
        ).toEqual({ kind: 'crypto', href: CRYPTO_ADD_MONEY_PATH })

        expect(
            workingAddMoneyRoute({
                report: reportWithLocal({ BRL: ON }),
                routes: [pixDepositRoute('ready')],
                residenceIso2s: ['BR'],
                disabledMantecaCurrencies: ['BRL'],
            })
        ).toEqual({ kind: 'pix', href: '/add-money/pix' })
    })
})
