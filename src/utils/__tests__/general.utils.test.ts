import {
    beginIntentionalLogout,
    otherCurrencyInAmountText,
    compactIban,
    formatIban,
    clearRedirectUrl,
    endIntentionalLogout,
    formatAmount,
    formatCurrency,
    formatExtendedNumber,
    formatNumberForDisplay,
    generateInviteCodeLink,
    getContributorsFromCharge,
    getInitialsFromName,
    getRedirectOrigin,
    getRedirectUrl,
    getRequestLink,
    formatTokenAmount,
    isAmbiguousAmountText,
    isUuid,
    printableUserHandle,
    saveRedirectUrl,
    saveToLocalStorage,
    toInviteCode,
} from '../general.utils'
import { AccountType } from '@/interfaces/interfaces'
import { type ChargeEntry, type Payment, type TStatus } from '@/services/services.types'

describe('General Utilities', () => {
    describe('Amount Formatting Utilities', () => {
        describe('formatTokenAmount', () => {
            // 8.2 * 100 is 819.9999999999999 in binary: a $8.20 request read "$8.19"
            it.each([
                ['8.20', '8.2'],
                ['0.29', '0.29'],
                ['1.13', '1.13'],
                ['8.199999', '8.19'],
            ])('shows %s as %s, without losing a cent', (raw, shown) => {
                expect(formatTokenAmount(raw, 2)).toBe(shown)
            })

            describe('input mode (forInput: true) - locale-aware handling', () => {
                // Note: These tests run with the test environment's locale
                // The actual behavior adapts to user's browser locale at runtime

                it('reads commas as thousands only when nothing else is possible', () => {
                    expect(formatTokenAmount('10,000.50', 2, true)).toBe('10000.50')
                    expect(formatTokenAmount('1,234,567', 2, true)).toBe('1234567')
                })

                it('rejects commas that are neither one decimal comma nor clean thousands groups', () => {
                    expect(formatTokenAmount('1,2,3', 2, true)).toBe('')
                    expect(formatTokenAmount('12,34,567', 2, true)).toBe('')
                    expect(formatTokenAmount('1,5.3', 2, true)).toBe('')
                    expect(formatTokenAmount('1,0000.5', 2, true)).toBe('')
                })

                it('reads a single comma as the decimal separator (TASK-23132)', () => {
                    // was read as thousands: "0,125" sent 125, a 1000x amount
                    expect(formatTokenAmount('0,125', 2, true)).toBe('0.12')
                    expect(formatTokenAmount('12,5000', 2, true)).toBe('12.50')
                    expect(formatTokenAmount('0,5', 2, true)).toBe('0.5')
                    expect(formatTokenAmount('1,000', 2, true)).toBe('1.00')
                    expect(formatTokenAmount('12,', 2, true)).toBe('12.')
                })

                it('reads es/pt thousands dots before a decimal comma (TASK-23499)', () => {
                    expect(formatTokenAmount('1.000,50', 2, true)).toBe('1000.50')
                    expect(formatTokenAmount('1.234.567,8', 2, true)).toBe('1234567.8')
                    expect(formatTokenAmount('1.000,', 2, true)).toBe('1000.')
                })

                it('keeps a dot without a comma as the decimal point', () => {
                    // the slider, suggestion and balance fill pass numbers the app wrote
                    // itself; "133.333" there is never a thousands group. user text is
                    // checked with isAmbiguousAmountText first (TASK-23499)
                    expect(formatTokenAmount('133.333', 2, true)).toBe('133.33')
                    expect(formatTokenAmount('1.234.567', 2, true)).toBe('')
                })

                it('rejects dots that are not clean thousands groups before a comma', () => {
                    expect(formatTokenAmount('1.00,5', 2, true)).toBe('')
                    expect(formatTokenAmount('1234.567,8', 2, true)).toBe('')
                    expect(formatTokenAmount('1,000.000,5', 2, true)).toBe('')
                    expect(formatTokenAmount('0.000,5', 2, true)).toBe('')
                })

                it('drops a currency sign around the amount (TASK-23499)', () => {
                    expect(formatTokenAmount('R$ 1.234,56', 2, true)).toBe('1234.56')
                    expect(formatTokenAmount('$12', 2, true)).toBe('12')
                    expect(formatTokenAmount('$ 12', 2, true)).toBe('12')
                    expect(formatTokenAmount('US$ 1,000.50', 2, true)).toBe('1000.50')
                    expect(formatTokenAmount('12,50 €', 2, true)).toBe('12.50')
                    expect(formatTokenAmount('$', 2, true)).toBe('')
                    expect(formatTokenAmount('-$5', 2, true)).toBe('')
                    expect(formatTokenAmount('$-5', 2, true)).toBe('')
                    expect(formatTokenAmount('abc$12', 2, true)).toBe('')
                    expect(formatTokenAmount('$5$', 2, true)).toBe('')
                    expect(formatTokenAmount('$ 5 €', 2, true)).toBe('')
                })

                it('reads a signed amount that is not ambiguous', () => {
                    expect(formatTokenAmount('$0,125', 2, true)).toBe('0.12')
                    expect(formatTokenAmount('$1,5', 2, true)).toBe('1.5')
                    expect(formatTokenAmount('R$ 1.000,00', 2, true)).toBe('1000.00')
                })

                it('reads spaces only as clean thousands groups (TASK-23499)', () => {
                    expect(formatTokenAmount('1 234,56', 2, true)).toBe('1234.56')
                    expect(formatTokenAmount('1\u00a0234,56', 2, true)).toBe('1234.56')
                    expect(formatTokenAmount('1\u202f234\u202f567', 2, true)).toBe('1234567')
                    expect(formatTokenAmount('12 5', 2, true)).toBe('')
                    expect(formatTokenAmount('1 23,5', 2, true)).toBe('')
                })

                it('should preserve progressive typing with decimal', () => {
                    expect(formatTokenAmount('123.', 2, true)).toBe('123.')
                    expect(formatTokenAmount('0.', 2, true)).toBe('0.')
                })

                it('should limit decimal places to maxFractionDigits', () => {
                    expect(formatTokenAmount('123.456789', 2, true)).toBe('123.45')
                    expect(formatTokenAmount('123.4', 2, true)).toBe('123.4')
                })

                it('should handle whole numbers', () => {
                    expect(formatTokenAmount('123', 2, true)).toBe('123')
                    expect(formatTokenAmount('1000', 2, true)).toBe('1000')
                })
            })
        })

        describe('isAmbiguousAmountText (TASK-23499)', () => {
            it('flags one separator before exactly 3 digits, with or without a sign', () => {
                // a thousand in one locale, a decimal in another: 1000x either way
                for (const text of [
                    '125.000',
                    '1,000',
                    '10,000',
                    ' 1.000 ',
                    '$1,000',
                    'R$ 1.000',
                    'R$ 50.000',
                    '1.000 €',
                ])
                    expect(isAmbiguousAmountText(text)).toBe(true)
            })

            it('does not flag amounts with one reading', () => {
                for (const text of [
                    '1.000,50',
                    '1,000.50',
                    '12.5',
                    '0,125',
                    '0.125',
                    '1234.567',
                    '1.25',
                    '12,5000',
                    '125000',
                    '$0,125',
                    'R$ 1.000,00',
                    '',
                ])
                    expect(isAmbiguousAmountText(text)).toBe(false)
            })
        })

        // TASK-24355: invalid display data is unavailable, never a fabricated zero.
        describe('formatAmount', () => {
            describe('edge cases', () => {
                it('should handle empty string', () => {
                    expect(formatAmount('')).toBe('—')
                })

                it('should handle invalid string input', () => {
                    expect(formatAmount('invalid')).toBe('—')
                })

                it('should handle NaN', () => {
                    expect(formatAmount(NaN)).toBe('—')
                })
            })

            describe('small numbers (< 0.01)', () => {
                it('should format to 2 significant digits', () => {
                    expect(formatAmount(0.0012345)).toBe('0.0012')
                    expect(formatAmount(0.00456)).toBe('0.0046')
                    expect(formatAmount(0.000789)).toBe('0.00079')
                })

                it('should handle negative small numbers', () => {
                    expect(formatAmount(-0.0012345)).toBe('-0.0012')
                    expect(formatAmount(-0.00456)).toBe('-0.0046')
                })

                it('should handle string inputs of small numbers', () => {
                    expect(formatAmount('0.0012345')).toBe('0.0012')
                    expect(formatAmount('-0.00456')).toBe('-0.0046')
                })
            })

            describe('regular numbers (≥ 0.01)', () => {
                it('should format to at most 2 decimal places', () => {
                    expect(formatAmount(1.23456)).toBe('1.23')
                    expect(formatAmount(10.9876)).toBe('10.99')
                    expect(formatAmount(0.01)).toBe('0.01')
                })

                it('should remove trailing zeros after decimal', () => {
                    expect(formatAmount('1.230')).toBe('1.23')
                    expect(formatAmount('1.200')).toBe('1.2')
                    expect(formatAmount(10.5)).toBe('10.5')
                })

                it('should handle negative numbers', () => {
                    expect(formatAmount(-1.23456)).toBe('-1.23')
                    expect(formatAmount('-10.9876')).toBe('-10.99')
                })
            })

            describe('whole numbers', () => {
                it('should remove decimal part if all zeros', () => {
                    expect(formatAmount('1000.00')).toBe('1000')
                    expect(formatAmount(1.0)).toBe('1')
                })

                it('should handle zero', () => {
                    expect(formatAmount(0)).toBe('0')
                    expect(formatAmount('0.00')).toBe('0')
                })

                it('should handle string whole numbers', () => {
                    expect(formatAmount('100')).toBe('100')
                    expect(formatAmount('-1000')).toBe('-1000')
                })
            })
        })

        describe('formatExtendedNumber', () => {
            describe('edge cases', () => {
                it('should handle empty string', () => {
                    expect(formatExtendedNumber('')).toBe('—')
                })

                it('should handle invalid string input', () => {
                    expect(formatExtendedNumber('invalid')).toBe('—')
                })

                it('should handle NaN', () => {
                    expect(formatExtendedNumber(NaN)).toBe('—')
                })

                it('should handle undefined and null', () => {
                    expect(formatExtendedNumber(undefined as any)).toBe('—')
                    expect(formatExtendedNumber(null as any)).toBe('—')
                })
            })

            describe('numbers with 6 or fewer digits', () => {
                // Unsuffixed, it is a money amount (design.md, copy → amounts):
                // separators, cents kept, no ".00" on a round amount.
                it('should not apply suffix for numbers with 6 or fewer digits', () => {
                    expect(formatExtendedNumber(12345)).toBe('12,345')
                    expect(formatExtendedNumber(999)).toBe('999')
                    expect(formatExtendedNumber(1000)).toBe('1,000')
                    expect(formatExtendedNumber(999999)).toBe('999,999')
                })

                it('should handle decimal numbers with 6 or fewer total digits', () => {
                    expect(formatExtendedNumber(12.34)).toBe('12.34')
                    expect(formatExtendedNumber(123.4)).toBe('123.40')
                    expect(formatExtendedNumber(0.123)).toBe('0.12')
                    expect(formatExtendedNumber(1234.5)).toBe('1,234.50')
                })

                it('keeps the cents of a home balance', () => {
                    expect(formatExtendedNumber('257.50')).toBe('257.50')
                    expect(formatExtendedNumber('257.00')).toBe('257')
                })

                it('should handle negative numbers with 6 or fewer digits', () => {
                    expect(formatExtendedNumber(-1234)).toBe('-1,234')
                    expect(formatExtendedNumber(-12.34)).toBe('-12.34')
                    expect(formatExtendedNumber(-99999)).toBe('-99,999')
                })

                it('should handle string inputs with 6 or fewer digits', () => {
                    expect(formatExtendedNumber('12345')).toBe('12,345')
                    expect(formatExtendedNumber('-1234')).toBe('-1,234')
                    expect(formatExtendedNumber('999.99')).toBe('999.99')
                })
            })

            describe('numbers exceeding 6 digits', () => {
                it('should format whole numbers exceeding 6 digits', () => {
                    expect(formatExtendedNumber(1234567)).toBe('1.23M')
                    expect(formatExtendedNumber(9876543)).toBe('9.88M')
                })

                it('should format decimal numbers exceeding 6 total digits', () => {
                    expect(formatExtendedNumber(1234.567)).toBe('1.23K')
                    expect(formatExtendedNumber(12345.67)).toBe('12.35K')
                })

                it('should format negative numbers exceeding 6 digits', () => {
                    expect(formatExtendedNumber(-1234567)).toBe('-1.23M')
                    expect(formatExtendedNumber(-1234.567)).toBe('-1.23K')
                })
            })

            describe('suffix selection', () => {
                it('should apply K suffix for appropriate ranges', () => {
                    expect(formatExtendedNumber(1234567)).toBe('1.23M')
                    expect(formatExtendedNumber(1234.567)).toBe('1.23K')
                })

                it('should apply M suffix for appropriate ranges', () => {
                    expect(formatExtendedNumber(12345678)).toBe('12.35M')
                    expect(formatExtendedNumber(123456789)).toBe('123.46M')
                })

                it('should apply B suffix for appropriate ranges', () => {
                    expect(formatExtendedNumber(1234567890)).toBe('1.23B')
                    expect(formatExtendedNumber(12345678901)).toBe('12.35B')
                })

                it('should apply T suffix for appropriate ranges', () => {
                    expect(formatExtendedNumber(1234567890000)).toBe('1.23T')
                    expect(formatExtendedNumber(12345678900000)).toBe('12.35T')
                })
            })

            describe('boundary cases', () => {
                it('should handle numbers at the 6-digit boundary', () => {
                    expect(formatExtendedNumber(999999)).toBe('999,999')
                    expect(formatExtendedNumber(1000000)).toBe('1M')
                    expect(formatExtendedNumber(999.9999)).toBe('1,000')
                    expect(formatExtendedNumber(999.99999)).toBe('1,000')
                })

                it('should handle numbers at suffix boundaries', () => {
                    expect(formatExtendedNumber(999999.9)).toBe('1M')
                    expect(formatExtendedNumber(999999999)).toBe('1B')
                    expect(formatExtendedNumber(999999999999)).toBe('1T')
                })
            })
        })
    })

    // design.md, copy → amounts: a USD amount rounds half-up to the cent, keeps
    // its cents, and shows no ".00" on a round amount.
    describe('formatCurrency', () => {
        it('rounds half-up to the cent', () => {
            expect(formatCurrency('1.127608')).toBe('1.13')
            expect(formatCurrency(1.125)).toBe('1.13')
            expect(formatCurrency('1.124')).toBe('1.12')
        })

        it('keeps the cents and drops ".00" on a round amount', () => {
            expect(formatCurrency('0.5')).toBe('0.50')
            expect(formatCurrency(10)).toBe('10')
            expect(formatCurrency('1999.999')).toBe('2,000')
            expect(formatCurrency('22.25')).toBe('22.25')
        })

        it('widens to more decimals for a rate or a full-precision USDC amount', () => {
            expect(formatCurrency('0.87694', 4)).toBe('0.8769')
            expect(formatCurrency('902.4', 4)).toBe('902.40')
            expect(formatCurrency('10.123456', 6)).toBe('10.123456')
        })

        it('is empty for no value', () => {
            expect(formatCurrency(undefined)).toBe('')
            expect(formatCurrency('')).toBe('')
        })
    })

    describe('formatNumberForDisplay', () => {
        it('rounds half-up, not down', () => {
            expect(formatNumberForDisplay('1.127608', { maxDecimals: 2 })).toBe('1.13')
            expect(formatNumberForDisplay('0.0004166666', { maxDecimals: 6 })).toBe('0.000417')
        })

        it("takes its decimals from the options, not from the input's trailing zeros", () => {
            expect(formatNumberForDisplay('20.00', { maxDecimals: 2 })).toBe('20')
            expect(formatNumberForDisplay('1.50', { maxDecimals: 6 })).toBe('1.5')
            expect(formatNumberForDisplay('1.5', { maxDecimals: 2, minDecimals: 2 })).toBe('1.50')
        })
    })

    describe('getRequestLink', () => {
        // getRequestLink uses payLinkUrl, which reads window.location.origin (so a
        // link shared from staging stays on staging) and prefixes /pay.
        // Mock origin so the assertions below stay origin-stable.
        const originalLocation = window.location
        beforeAll(() => {
            Object.defineProperty(window, 'location', {
                value: new URL('https://peanut.example.org'),
                writable: true,
            })
        })
        afterAll(() => {
            Object.defineProperty(window, 'location', { value: originalLocation, writable: true })
        })

        it.each([
            // For Peanut Wallet users (username-based links)
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // For Peanut Wallet users with token amount
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    tokenAmount: '10',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/10?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    tokenAmount: '10.000000',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/10?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    tokenAmount: '10.110000',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/10.11?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // For Peanut Wallet users with token amount and symbol
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    tokenAmount: '10',
                    tokenSymbol: 'ETH',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/10ETH?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // For EVM address users (address-based links)
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.EVM_ADDRESS,
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    chainId: '1',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink:
                    'https://peanut.example.org/pay/0x1234567890123456789012345678901234567890@1/?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // For EVM address users with token amount
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.EVM_ADDRESS,
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    chainId: '1',
                    tokenAmount: '5.5',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink:
                    'https://peanut.example.org/pay/0x1234567890123456789012345678901234567890@1/5.5?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // For EVM address users with token amount and symbol
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.EVM_ADDRESS,
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    chainId: '1',
                    tokenAmount: '5.5',
                    tokenSymbol: 'USDC',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink:
                    'https://peanut.example.org/pay/0x1234567890123456789012345678901234567890@1/5.5USDC?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // Using chargeId instead of uuid
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    chargeId: 'charge_123456789',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/?chargeId=charge_123456789',
            },
            // The bug we're fixing: BE returns an EVM_ADDRESS-typed account
            // for a recipient that DOES have a Peanut user attached. Username
            // wins regardless of `type`.
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.EVM_ADDRESS,
                        user: {
                            username: 'hugo0',
                        },
                    },
                    recipientAddress: '0xb009da0b0824ba04bfd7eb2757e064a8e184d338',
                    chainId: '42161',
                    tokenAmount: '0.38',
                    tokenSymbol: 'USDC',
                    uuid: '04acc664-c572-4d12-bb15-6d286ac80e81',
                },
                expectedLink: 'https://peanut.example.org/pay/hugo0/0.38USDC?id=04acc664-c572-4d12-bb15-6d286ac80e81',
            },
            // Defensive: unprojected Prisma enum value flowing through. Same
            // outcome — username wins.
            {
                requestData: {
                    recipientAccount: {
                        type: 'WALLET_SMART',
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    chainId: '1',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // PEANUT_WALLET type with no `user` field — previously threw
            // TypeError via `user!.username`. Now falls back to the address
            // gracefully.
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    chainId: '42161',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink:
                    'https://peanut.example.org/pay/0x1234567890123456789012345678901234567890@42161/?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
            // Token symbol but no amount
            {
                requestData: {
                    recipientAccount: {
                        type: AccountType.PEANUT_WALLET,
                        user: {
                            username: 'satoshi',
                        },
                    },
                    recipientAddress: '0x1234567890123456789012345678901234567890',
                    tokenSymbol: 'ETH',
                    uuid: 'c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
                },
                expectedLink: 'https://peanut.example.org/pay/satoshi/ETH?id=c4fc57cb-deae-4ea2-bdb3-aeaa996255ad',
            },
        ])('should return the correct link', ({ requestData, expectedLink }) => {
            expect(getRequestLink(requestData)).toBe(expectedLink)
        })
    })

    describe('isUuid', () => {
        it('matches lowercase, uppercase, and mixed-case UUIDs', () => {
            expect(isUuid('7077676f-2bba-4ef2-b2ab-2d37aed69c69')).toBe(true)
            expect(isUuid('7077676F-2BBA-4EF2-B2AB-2D37AED69C69')).toBe(true)
            expect(isUuid('c4fc57cb-deae-4ea2-bdb3-aeaa996255ad')).toBe(true)
        })

        it('rejects non-UUID strings', () => {
            expect(isUuid('alice')).toBe(false)
            expect(isUuid('')).toBe(false)
            expect(isUuid('0x1234567890123456789012345678901234567890')).toBe(false)
            // Missing one hex char in the last group.
            expect(isUuid('7077676f-2bba-4ef2-b2ab-2d37aed69c6')).toBe(false)
            // Wrong delimiter.
            expect(isUuid('7077676f2bba4ef2b2ab2d37aed69c69')).toBe(false)
        })
    })

    describe('printableUserHandle', () => {
        it('shortens UUID identifiers so the activity feed never renders the full string', () => {
            const out = printableUserHandle('7077676f-2bba-4ef2-b2ab-2d37aed69c69')
            expect(out).not.toBe('7077676f-2bba-4ef2-b2ab-2d37aed69c69')
            expect(out).toContain('...')
            expect(out.length).toBeLessThan('7077676f-2bba-4ef2-b2ab-2d37aed69c69'.length)
        })

        it('shortens EVM addresses', () => {
            const out = printableUserHandle('0x1234567890123456789012345678901234567890')
            expect(out).toContain('...')
        })

        it('leaves real usernames untouched', () => {
            expect(printableUserHandle('alice')).toBe('alice')
            expect(printableUserHandle('hugo.peanut')).toBe('hugo.peanut')
        })

        it('returns empty string unchanged', () => {
            expect(printableUserHandle('')).toBe('')
        })
    })

    describe('generateInviteCodeLink', () => {
        const originalLocation = window.location
        beforeAll(() => {
            Object.defineProperty(window, 'location', {
                value: new URL('https://peanut.example.org'),
                writable: true,
            })
        })
        afterAll(() => {
            Object.defineProperty(window, 'location', { value: originalLocation, writable: true })
        })

        it('emits a username-only invite code (no INVITESYOU, no suffix)', () => {
            const { inviteCode, inviteLink } = generateInviteCodeLink('alice')
            expect(inviteCode).toBe('alice')
            expect(inviteLink).toBe('https://peanut.example.org/invite?code=alice')
        })

        it('lowercases mixed-case usernames', () => {
            const { inviteCode, inviteLink } = generateInviteCodeLink('Alice')
            expect(inviteCode).toBe('alice')
            expect(inviteLink).toBe('https://peanut.example.org/invite?code=alice')
        })
    })

    describe('toInviteCode', () => {
        it('returns the bare lowercased username — no INVITESYOU, no suffix', () => {
            expect(toInviteCode('alice')).toBe('alice')
            expect(toInviteCode('Alice')).toBe('alice')
            expect(toInviteCode('HUGO')).toBe('hugo')
        })

        it('tolerates hand-typed input: trims whitespace, strips a leading @', () => {
            expect(toInviteCode('@alice')).toBe('alice')
            expect(toInviteCode(' @Alice ')).toBe('alice')
            expect(toInviteCode('  hugo')).toBe('hugo')
        })

        it('passes legacy invite codes through with unchanged meaning (BE uppercases before parsing)', () => {
            expect(toInviteCode('ALICEINVITESYOU610')).toBe('aliceinvitesyou610')
        })
    })

    describe('getContributorsFromCharge', () => {
        const makePayment = (status: TStatus, username: string | null): Payment => ({
            uuid: `pay-${username ?? 'anon'}-${status}`,
            chargeUuid: 'charge-1',
            payerTransactionHash: '0xhash',
            payerChainId: '1',
            paidTokenAddress: '0xtoken',
            paidAmountInRequestedToken: '10',
            payerAddress: '0xpayer',
            fulfillmentTransactionHash: null,
            status,
            reason: null,
            createdAt: '2026-01-01T00:00:00Z',
            verifiedAt: null,
            payerAccount: {
                userId: username ? 'user-id' : null,
                identifier: username ?? '0xanon',
                type: 'PEANUT',
                user: username ? { username, bridgeKycStatus: 'approved' } : null,
            },
        })

        const makeCharge = (uuid: string, payments: Payment[]): ChargeEntry =>
            ({
                uuid,
                tokenAmount: '10',
                payments,
                fulfillmentPayment: null,
            }) as ChargeEntry

        it('drops charges that have no successful payment', () => {
            const charges = [makeCharge('c1', [makePayment('FAILED', 'bob'), makePayment('PENDING', 'bob')])]
            expect(getContributorsFromCharge(charges)).toEqual([])
        })

        it('counts only charges with a successful payment (no inflated count)', () => {
            const charges = [
                makeCharge('c1', [makePayment('SUCCESSFUL', 'alice')]),
                makeCharge('c2', [makePayment('FAILED', 'bob')]),
            ]
            const contributors = getContributorsFromCharge(charges)
            expect(contributors).toHaveLength(1)
            expect(contributors[0].username).toBe('alice')
        })

        it('picks the last SUCCESSFUL payment, not the last payment overall', () => {
            // a failed retry after a successful payment must not surface the failed payer
            const charges = [makeCharge('c1', [makePayment('SUCCESSFUL', 'alice'), makePayment('FAILED', 'mallory')])]
            const contributors = getContributorsFromCharge(charges)
            expect(contributors).toHaveLength(1)
            expect(contributors[0].username).toBe('alice')
        })

        // TASK-22625 — the contributor rows render this avatar.
        it('carries the payer picked avatar', () => {
            const payment = makePayment('SUCCESSFUL', 'alice')
            payment.payerAccount!.user!.avatarKey = 'basic.frog'
            const contributors = getContributorsFromCharge([makeCharge('c1', [payment])])
            expect(contributors[0].person).toMatchObject({ username: 'alice', avatarKey: 'basic.frog' })
        })

        it('reports null for an anonymous on-chain contributor', () => {
            const contributors = getContributorsFromCharge([makeCharge('c1', [makePayment('SUCCESSFUL', null)])])
            expect(contributors[0].isPeanutUser).toBe(false)
            expect(contributors[0].person).toBeNull()
        })

        // TASK-23856: $99.16 asked, Hugo paid $40.65, a second payer's $58.51
        // charge received 33 USDC. The rows read $40.65 + $58.51 = $99.16 beside
        // "$73.65 contributed".
        it('shows what each contributor paid, so the rows add up to the collected total', () => {
            const charges = [
                {
                    ...makeCharge('hugo', [makePayment('SUCCESSFUL', 'hugo')]),
                    tokenAmount: '40.65',
                    settledAmount: '40.65',
                    partialPayment: false,
                },
                {
                    ...makeCharge('short', [makePayment('SUCCESSFUL', null)]),
                    tokenAmount: '58.51',
                    settledAmount: '33',
                    partialPayment: true,
                },
            ]
            const contributors = getContributorsFromCharge(charges)
            expect(contributors.map((c) => c.amount)).toEqual(['40.65', '33'])
            expect(contributors.reduce((sum, c) => sum + Number(c.amount), 0)).toBeCloseTo(73.65, 2)
        })

        it('keeps the asked amount on an API that sends no settled figure', () => {
            const [contributor] = getContributorsFromCharge([makeCharge('c1', [makePayment('SUCCESSFUL', 'alice')])])
            expect(contributor.amount).toBe('10')
        })
    })

    /*
     * An explicit logout ends in a hard nav to /setup, but emptying the user
     * cache first re-runs the auth gate, which stores the CURRENT path as the
     * post-auth destination — and the logout button lives on /profile, so the
     * next account created on this device was redirected onto the previous
     * session's page instead of /home.
     */
    describe('post-auth redirect through an intentional logout', () => {
        beforeEach(() => {
            endIntentionalLogout()
            localStorage.clear()
            window.history.replaceState({}, '', '/profile')
        })
        afterEach(() => {
            endIntentionalLogout()
            clearRedirectUrl()
        })

        it('stores the current path for a normal auth-gate bounce', () => {
            saveRedirectUrl()
            expect(getRedirectUrl()).toBe('/profile')
            // a caller that says nothing is storing someone's own intent
            expect(getRedirectOrigin()).toBe('deep-link')
        })

        it('keeps the origin with the path in one record, cleared together', () => {
            saveRedirectUrl('session-end')
            expect(getRedirectOrigin()).toBe('session-end')

            clearRedirectUrl()
            expect(getRedirectUrl()).toBeNull()
            expect(getRedirectOrigin()).toBeNull()
        })

        it('reads a record from before the origin existed as unclassified, not intent', () => {
            // the shape the deployed version wrote: a bare path
            saveToLocalStorage('redirect', '/profile')

            expect(getRedirectUrl()).toBe('/profile')
            expect(getRedirectOrigin()).toBeNull()
        })

        it('reports an unusable record as no record at all', () => {
            saveToLocalStorage('redirect', { origin: 'deep-link' })

            expect(getRedirectUrl()).toBeNull()
            expect(getRedirectOrigin()).toBeNull()
        })

        it('stores nothing once a logout is under way', () => {
            beginIntentionalLogout()
            saveRedirectUrl()
            expect(getRedirectUrl()).toBeNull()
        })

        it('resumes storing when the logout failed and the app kept running', () => {
            beginIntentionalLogout()
            endIntentionalLogout()
            saveRedirectUrl()
            expect(getRedirectUrl()).toBe('/profile')
        })
    })

    describe('saveToLocalStorage', () => {
        it('logs the key but never the stored value', () => {
            // a send link carries its password in the fragment: a bearer secret
            const link = 'https://peanut.me/claim?c=42161&v=v4.3&i=7#p=s3cr3tPassw0rd'
            const log = jest.spyOn(console, 'log').mockImplementation(() => {})
            try {
                expect(saveToLocalStorage('claim-link-slot::42161:v4.3:7', link)).toBe(true)
                const logged = JSON.stringify(log.mock.calls)
                expect(logged).toContain('claim-link-slot::42161:v4.3:7')
                expect(logged).not.toContain('s3cr3tPassw0rd')
            } finally {
                log.mockRestore()
            }
        })
    })

    describe('getInitialsFromName', () => {
        it('takes the first letter of the first two words, or two letters of one word', () => {
            expect(getInitialsFromName('ana maria lopez')).toBe('AM')
            expect(getInitialsFromName('  konrad ')).toBe('KO')
        })

        // An invitee who never finished signup has no username and no name
        // (TASK-24036): the invites screen must render, not crash.
        it.each([null, undefined, '', '   '])('returns no initials for a missing name (%p)', (name) => {
            expect(getInitialsFromName(name)).toBe('')
        })
    })
})

// TASK-24355: missing/invalid display data must never be formatted as a number.
describe('numeric formatting boundaries', () => {
    it('rejects nonfinite and partial raw token amounts without throwing', () => {
        for (const value of [NaN, Infinity, -Infinity, '12garbage', '4,000', '9'.repeat(400)]) {
            expect(formatTokenAmount(value)).toBeUndefined()
        }
        expect(formatTokenAmount('9'.repeat(400), 2, true)).toBe('')
    })

    it('can display whole-unit tokens at zero fraction digits', () => {
        expect(formatTokenAmount(0, 0)).toBe('0')
        expect(formatTokenAmount(10, 0)).toBe('10')
        expect(formatTokenAmount(999.99, 0)).toBe('999')
    })

    it('returns unavailable for arithmetic overflow rather than emitting infinity', () => {
        expect(formatTokenAmount(Number.MAX_VALUE, 2)).toBeUndefined()
        expect(formatAmount(Infinity)).toBe('—')
        expect(formatExtendedNumber(Infinity)).toBe('—')
        expect(formatNumberForDisplay('9'.repeat(400))).toBe('—')
    })
})

describe('otherCurrencyInAmountText', () => {
    it.each([
        ['€25', '$', { sign: '€', currency: 'USD' }],
        ['25 €', 'USD', { sign: '€', currency: 'USD' }],
        ['R$ 10', '$', { sign: 'R$', currency: 'USD' }],
        ['£5', '€', { sign: '£', currency: 'EUR' }],
        ['$25', '€', { sign: '$', currency: 'EUR' }],
    ])('%j in a %j field names another currency', (text, field, expected) => {
        expect(otherCurrencyInAmountText(text, field)).toEqual(expected)
    })

    it.each([
        ['25', '$'],
        ['$25', '$'],
        ['US$25', '$'],
        ['€25', '€'],
        ['25 €', 'EUR'],
        ['R$ 1.234,56', 'R$'],
        // "$" is also the peso: no verdict in a peso or real field
        ['$10', 'ARS'],
        ['$10', 'R$'],
        // a field with no known currency keeps today's behaviour
        ['€25', 'some token'],
    ])('%j in a %j field passes', (text, field) => {
        expect(otherCurrencyInAmountText(text, field)).toBeNull()
    })
})

describe('formatIban', () => {
    it('groups a compact IBAN in fours', () => {
        expect(formatIban('lu894080000041403511')).toBe('LU89 4080 0000 4140 3511')
    })

    it('regroups an IBAN that arrives already grouped, never splitting a group (blind QA, Release 171)', () => {
        expect(formatIban('LU89 4080 0000 4140 3511')).toBe('LU89 4080 0000 4140 3511')
        expect(formatIban('LU89  4080 0000\t4140 3511 ')).toBe('LU89 4080 0000 4140 3511')
    })

    it('leaves a non-IBAN account number as it is', () => {
        expect(formatIban('123456789')).toBe('123456789')
    })
})

describe('compactIban', () => {
    it('gives the IBAN without spaces, uppercase', () => {
        expect(compactIban('lu89 4080 0000 4140 3511')).toBe('LU894080000041403511')
    })
})
