import { type PaymentLink } from '@/interfaces/interfaces'
import { knerdTitle } from '@/components/0_Bruddle/Title.consts'
import { formatBankAmount } from '@/utils/currency'

/** A fiat amount as money in its currency ("R$503"); a token amount by its symbol, USDC as dollars. */
function formatReceiptAmount(amount: number, token?: string, currency?: string) {
    if (currency) return formatBankAmount(amount, currency)
    return token && token.toLowerCase() !== 'usdc' ? `${amount} ${token}` : `$${amount}`
}

export function ReceiptCardOG({
    link,
    currency,
    iconSrc,
    logoSrc,
    arrowSrcs,
}: {
    link: PaymentLink & { token?: string }
    /** the receipt headline's currency (`receiptHeadlineAmount`); absent on a paid request's card */
    currency?: string
    iconSrc: string
    logoSrc: string
    scribbleSrc: string
    arrowSrcs?: {
        topLeft: string
        topRight: string
        bottomLeft: string
        bottomRight: string
    }
}) {
    /* ----- palette ----- */
    const pink = '#fe91e6'

    /* ----- outer white frame ----- */
    return (
        <div
            style={{
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 16,
                width: 1200,
                height: 630,
                border: '3px solid #000',
                backgroundColor: pink,
                padding: 48,
                color: '#000',
            }}
        >
            {/* Receipt for text */}
            <p
                style={{
                    fontFamily: 'Montserrat Medium',
                    fontWeight: 500,
                    fontSize: 60,
                    margin: 0,
                    marginTop: 10,
                    marginBottom: 20,
                    letterSpacing: '-0.03em',
                }}
            >
                Receipt for
            </p>

            {/* Big amount display with knerd fonts and arrows */}
            {link.amount > 0 && (
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        width: '100%',
                        marginTop: 80,
                        marginBottom: 40,
                        marginLeft: -50, // More centered but still slightly to the left
                    }}
                >
                    <p
                        style={{
                            position: 'relative',
                            display: 'block',
                            fontSize: 250,
                            lineHeight: 1,
                            margin: 0,
                        }}
                    >
                        {/* Top-left arrow */}
                        {arrowSrcs && (
                            <img
                                src={arrowSrcs.topLeft}
                                width={100}
                                height={100}
                                alt=""
                                style={{
                                    position: 'absolute',
                                    top: -110,
                                    left: -60,
                                    pointerEvents: 'none',
                                }}
                            />
                        )}

                        {/* Top-right arrow */}
                        {arrowSrcs && (
                            <img
                                src={arrowSrcs.topRight}
                                width={130}
                                height={80}
                                alt=""
                                style={{
                                    position: 'absolute',
                                    top: -90,
                                    right: -100,
                                    pointerEvents: 'none',
                                    transform: 'rotate(5deg)',
                                }}
                            />
                        )}

                        {/* fill + outline lean together by the Knerd line-1 tilt, as Title does */}
                        <span
                            style={{
                                position: 'relative',
                                display: 'flex',
                                transform: `rotate(${knerdTitle.lineTilt[0]}deg)`,
                            }}
                        >
                            {/* White fill */}
                            <span
                                style={{
                                    fontFamily: 'Knerd Filled',
                                    color: '#fff',
                                    letterSpacing: knerdTitle.letterSpacing,
                                }}
                            >
                                {formatReceiptAmount(link.amount, link.token, currency)}
                            </span>

                            {/* Black outline */}
                            <span
                                aria-hidden="true"
                                style={{
                                    position: 'absolute',
                                    top: knerdTitle.outlineOffset.y,
                                    left: knerdTitle.outlineOffset.x,
                                    fontFamily: 'Knerd Outline',
                                    color: '#000',
                                    pointerEvents: 'none',
                                    transformOrigin: 'top left',
                                    transform: `scale(${knerdTitle.outlineScale})`,
                                    letterSpacing: knerdTitle.letterSpacing,
                                }}
                            >
                                {formatReceiptAmount(link.amount, link.token, currency)}
                            </span>
                        </span>

                        {/* Bottom-left arrow */}
                        {arrowSrcs && (
                            <img
                                src={arrowSrcs.bottomLeft}
                                width={64}
                                height={96}
                                alt=""
                                style={{
                                    position: 'absolute',
                                    bottom: 10,
                                    left: -20,
                                    pointerEvents: 'none',
                                }}
                            />
                        )}

                        {/* Bottom-right arrow */}
                        {arrowSrcs && (
                            <img
                                src={arrowSrcs.bottomRight}
                                width={40}
                                height={60}
                                alt=""
                                style={{
                                    position: 'absolute',
                                    bottom: 10,
                                    right: -20,
                                    pointerEvents: 'none',
                                    transform: 'rotate(-15deg)',
                                }}
                            />
                        )}
                    </p>
                </div>
            )}

            {/* Sent via text with inline logo */}
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 16,
                    marginTop: 10,
                }}
            >
                <p
                    style={{
                        fontFamily: 'Montserrat Medium',
                        fontWeight: 500,
                        fontSize: 56,
                        margin: 0,
                        letterSpacing: '-0.03em',
                    }}
                >
                    sent via
                </p>
                <img src={iconSrc} width={42} height={54} alt="Peanut icon" />
                <img src={logoSrc} width={158} height={32} alt="Peanut logo" />
            </div>
        </div>
    )
}
