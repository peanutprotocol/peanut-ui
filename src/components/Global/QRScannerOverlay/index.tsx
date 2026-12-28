'use client'

import { resolveEns } from '@/app/actions/ens'
import { useToast } from '@/components/0_Bruddle/Toast'
import ActionModal, {
    type ActionModalButtonProps,
    type ActionModalTertiaryCta,
    type ActionModalTone,
} from '@/components/Global/ActionModal'
import QRBottomDrawer from '@/components/Global/QRBottomDrawer'
import QRScanner from '@/components/Global/QRScanner'
import { EQrType, NAME_BY_QR_TYPE, parseEip681, recognizeQr } from '@/components/Global/DirectSendQR/utils'
import { useAuth } from '@/context/authContext'
import { usePixPayBlock } from '@/features/pix/usePixPayBlock'
import { usePixKeySend } from '@/features/pix/usePixKeySend'
import { PIX_SEND_PATH } from '@/features/pix/pix.routes'
import { EMPTY_PIX_WITHDRAW_DRAFT, keepPixWithdrawDraft } from '@/features/pix/pixWithdrawDraft'
import { openBrazilPausedDrawer } from '@/features/brazil-pause/brazil-paused-drawer-store'
import { useModalsContext } from '@/context/ModalsContext'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { PUSH_PROMPT_TRIGGERS } from '@/constants/push-prompt.consts'
import { offerPushPrompt } from '@/hooks/useNotifications'
import { BASE_URL } from '@/constants/general.consts'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import { openExternalUrl } from '@/utils/capacitor'

const qrRedirectLookupDecoder = customDecoder<{ claimed?: boolean; redirectUrl?: string }>(
    'QrRedirectLookup',
    (body) => {
        if (!isRecord(body)) return null
        return {
            claimed: typeof body.claimed === 'boolean' ? body.claimed : undefined,
            redirectUrl: typeof body.redirectUrl === 'string' ? body.redirectUrl : undefined,
        }
    }
)
import { pixKeyToQrPayUrl } from '@/utils/pix.utils'
import { extractPaymentValue } from '@/utils/clipboard-extract.utils'
import { sanitizeRedirectURL } from '@/utils/cookie-url.utils'
import { recipientPayUrl, qrClaimUrl, deepLinkToNativePath } from '@/utils/native-routes'
import { qrTelemetry, reportQrScanError } from '@/components/Global/QRScanner/utils'
import { stashScannedDestination, withdrawScanEntryUrl, withdrawTokenForRequest } from '@/features/withdraw/destination'
import { getSupportedChainsAndTokens } from '@/app/actions/supported-chains'
import { PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import { useTranslations } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import posthog from 'posthog-js'
import { useState } from 'react'
import { useAppHaptic } from '@/hooks/useAppHaptic'

enum EModalType {
    QR_NOT_SUPPORTED = 'QR_NOT_SUPPORTED',
    EXTERNAL_URL = 'EXTERNAL_URL',
    UNRECOGNIZED = 'UNRECOGNIZED',
    PIX_RECURRING = 'PIX_RECURRING',
    ARGENTINA_ALIAS = 'ARGENTINA_ALIAS',
}

interface QrResultModalProps {
    visible: boolean
    modalContent: EModalType | undefined
    qrType: EQrType | undefined
    redirectTo: string | undefined
    onClose: () => void
    onScanAgain: () => void
}

interface QrResultModalContent {
    tone: ActionModalTone
    title: string
    description: React.ReactNode
    ctas: ActionModalButtonProps[]
    tertiaryCta?: ActionModalTertiaryCta
}

function QrResultModal({ visible, modalContent, qrType, redirectTo, onClose, onScanAgain }: QrResultModalProps) {
    const t = useTranslations('global')
    const tCommon = useTranslations('common')
    const toast = useToast()

    if (!modalContent) return null

    const qrName = (qrType && NAME_BY_QR_TYPE[qrType]) ?? ''
    const closeAfterNavigation = () => setTimeout(onClose, 750)
    // Anything but http(s) is refused rather than forwarded. openExternalUrl falls
    // back to window.open/location.assign off-native, so a scanned `javascript:`
    // or `data:` payload would run as the app origin — and the URL regex that
    // classifies a scan as EQrType.URL admits schemed payloads.
    //
    // The verdict comes from the parser, not from a regex on the scan: a string
    // that merely starts with "https://" is not the same claim as a URL whose
    // parsed protocol is https, and what gets opened is the parsed href, so the
    // value the user was shown and approved is the one handed to the browser.
    const externalUrl = (() => {
        if (!redirectTo) return undefined
        // scheme-less QR payloads ("example.com/x") make Browser.open throw —
        // the tap died silently.
        const candidate = /^[a-z][a-z0-9+.-]*:/i.test(redirectTo) ? redirectTo : `https://${redirectTo}`
        try {
            const parsed = new URL(candidate)
            return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined
        } catch {
            return undefined
        }
    })()

    const unrecognizedContent: QrResultModalContent = {
        tone: 'error',
        title: t('qrScannerOverlay.titleUnrecognized'),
        description: t('qrScannerOverlay.unrecognized'),
        // the message closed the scanner; a button reopens it, never a timer: a camera still on the code would loop
        ctas: [{ text: tCommon('tryAgain'), shadowSize: '4', onClick: onScanAgain }],
        tertiaryCta: { text: tCommon('close'), onClick: onClose },
    }
    const openExternal = async () => {
        if (externalUrl) {
            try {
                await openExternalUrl(externalUrl)
            } catch {
                toast.error(tCommon('somethingWentWrong'))
            }
        }
        closeAfterNavigation()
    }

    const contents: Record<EModalType, QrResultModalContent> = {
        [EModalType.QR_NOT_SUPPORTED]: {
            tone: 'info',
            title: t('qrScannerOverlay.titleNotSupported', { qrName }),
            description: t('qrScannerOverlay.notSupportedWorking'),
            ctas: [{ text: tCommon('close'), shadowSize: '4', onClick: onClose }],
        },
        // A payload that is not an http(s) link is not one the user can be asked
        // to trust, so it is reported as unrecognised instead of offered.
        [EModalType.EXTERNAL_URL]: externalUrl
            ? {
                  tone: 'attention',
                  title: t('qrScannerOverlay.titleExternalUrl'),
                  description: (
                      <>
                          <p>{t('qrScannerOverlay.externalUrlIntro')}</p>
                          <p className="font-bold break-all">{externalUrl}</p>
                          <p>{t('qrScannerOverlay.externalUrlTrust')}</p>
                      </>
                  ),
                  ctas: [{ text: t('qrScannerOverlay.openLink'), shadowSize: '4', onClick: () => void openExternal() }],
                  tertiaryCta: { text: tCommon('close'), onClick: onClose },
              }
            : unrecognizedContent,
        [EModalType.UNRECOGNIZED]: unrecognizedContent,
        [EModalType.PIX_RECURRING]: {
            tone: 'info',
            title: t('qrScannerOverlay.titlePixRecurring'),
            description: (
                <>
                    <p>{t('qrScannerOverlay.pixRecurringIntro')}</p>
                    <p>{t('qrScannerOverlay.pixRecurringBody')}</p>
                </>
            ),
            ctas: [{ text: t('qrScannerOverlay.okay'), shadowSize: '4', onClick: onClose }],
        },
        [EModalType.ARGENTINA_ALIAS]: {
            tone: 'info',
            title: t('qrScannerOverlay.titleArgentinaAlias'),
            description: (
                <>
                    <p>{t('qrScannerOverlay.argentinaAliasIntro')}</p>
                    <p>{t('qrScannerOverlay.argentinaAliasBody')}</p>
                </>
            ),
            ctas: [{ text: t('qrScannerOverlay.okay'), shadowSize: '4', onClick: onClose }],
        },
    }

    return (
        <ActionModal
            visible={visible}
            onClose={onClose}
            preventClose={modalContent !== EModalType.QR_NOT_SUPPORTED}
            hideModalCloseButton
            {...contents[modalContent]}
        />
    )
}

export default function QRScannerOverlay() {
    const t = useTranslations('global')
    const [isModalOpen, setIsModalOpen] = useState(false)
    // camera-permission recovery is a z-50 sheet inside the scanner; the my-QR
    // peek floats at z-60 and must clear out while it is up
    const [isCameraRecoveryOpen, setIsCameraRecoveryOpen] = useState(false)
    const [qrType, setQrType] = useState<EQrType | undefined>(undefined)
    const [redirectTo, setRedirectTo] = useState<string | undefined>(undefined)
    const [modalContent, setModalContent] = useState<EModalType | undefined>(undefined)
    const router = useRouter()
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const toast = useToast()
    const { user } = useAuth()
    // the pay:PIX_BR route says whether a Pix payment can start: the Brazil pause, or a residence it does not serve
    const pixBlock = usePixPayBlock()
    // a bare Pix key is a send: a withdraw route on Avenia pays it (`pixKeySend`)
    const pixKeySend = usePixKeySend()
    // A signed-in scan of an EVM destination is the user's own payout, so it
    // goes into the crypto withdrawal. A guest keeps the payment page.
    const isLoggedIn = !!user?.user?.userId
    const payUserUrl = user?.user.username ? `${BASE_URL}/pay/${user.user.username}` : ''
    const { triggerHaptic } = useAppHaptic()
    const { isQRScannerOpen, setIsQRScannerOpen } = useModalsContext()

    const showModal = (type: EModalType) => {
        setModalContent(type)
        setIsModalOpen(true)
        setIsQRScannerOpen(false)
    }

    const processQRCode = async (data: string): Promise<{ success: boolean; error?: string }> => {
        triggerHaptic()

        let redirectUrl: string | undefined = undefined
        let toConfirmUrl: string | undefined = undefined
        const normalized = data.toLowerCase()
        // Recognize the RAW scan: in base58 the case IS the address (a lowercase l
        // is not a Solana character, and Tron anchors on an uppercase T), so
        // lowercasing first lost ~half of all Solana and every Tron address.
        // Retry lowercased only when the payload is all-uppercase — QR alphanumeric
        // mode encodes uppercase only, so that case came from the encoder. Any
        // lowercase letter means the case is the user's, and a mixed-case EIP-55
        // checksum must stay rejectable instead of laundered into a payable address.
        // `scanned` is the value `recognized` describes — the raw payload, or that
        // lowercased retry. A Solana address is paid out verbatim from it, so the
        // two must never drift apart.
        //
        // The retry is only sound for the case-INSENSITIVE formats. For base58 it
        // launders: an all-uppercase payload that fails raw recognition failed
        // because it holds a character base58 excludes (`O`), and lowercasing
        // turns that into a legal one — a different account, which nobody
        // controls. Recognizing it as Solana was harmless while Solana was
        // refused; it is a wrong payout address now that it is paid. Tron needs
        // no such guard: its pattern is anchored on an uppercase `T`, which a
        // lowercased payload can never match.
        let scanned = data
        let recognized = recognizeQr(data)
        if (!recognized && data === data.toUpperCase()) {
            const retried = recognizeQr(normalized)
            if (retried && retried !== EQrType.SOLANA_ADDRESS) {
                recognized = retried
                scanned = normalized
            }
        }

        posthog.capture(ANALYTICS_EVENTS.QR_SCANNED, { qr_type: recognized, ...qrTelemetry(data) })

        // the key goes in the account's draft, never the URL (`pixWithdrawDraft`); a merchant code stays on the pay route
        if (recognized === EQrType.PIX_KEY && pixKeySend.via === 'withdraw') {
            keepPixWithdrawDraft(user?.user?.userId, 'send', {
                ...EMPTY_PIX_WITHDRAW_DRAFT,
                destination: scanned.trim(),
            })
            setIsQRScannerOpen(false)
            router.push(PIX_SEND_PATH)
            return { success: true }
        }
        if ((recognized === EQrType.PIX || recognized === EQrType.PIX_KEY) && pixBlock) {
            setIsQRScannerOpen(false)
            openBrazilPausedDrawer(pixBlock)
            return { success: true }
        }
        if (!recognized) {
            // Pasted text is often prose with an address embedded ("...0xabc... is
            // the Arbitrum address..."). Pull a valid EVM address out and re-process
            // it as a clean value before giving up. One level of recursion only —
            // the extracted value is a bare address, which recognizeQr matches.
            const embeddedAddress = extractPaymentValue(data, 'evmAddress')
            if (embeddedAddress && embeddedAddress.toLowerCase() !== normalized) {
                return processQRCode(embeddedAddress)
            }
            showModal(EModalType.UNRECOGNIZED)
            return { success: true }
        }
        setQrType(recognized as EQrType)
        switch (recognized) {
            case EQrType.PEANUT_URL:
                {
                    let path = data.replace(/^https?:\/\/(www\.)?/, '').replace(/^[^/]+/, '')

                    if (!path.startsWith('/')) {
                        path = '/' + path
                    }

                    if (path.startsWith('/qr/')) {
                        const redirectQrCode = path.substring(4)

                        try {
                            const response = await serverFetch(`/qr/${redirectQrCode}`, {
                                method: 'GET',
                                redactTelemetry: true,
                            })
                            const decoded = await decodeApiResponse(response, qrRedirectLookupDecoder, {
                                route: '/qr/:code',
                                method: 'GET',
                                fallbackMessage: 'Failed to look up QR redirect',
                            })

                            if (decoded.ok && decoded.data.claimed && decoded.data.redirectUrl) {
                                // The server sends an absolute peanut.me URL —
                                // pushed raw it left the app (Safari on iOS, a
                                // /setup bounce on Android). Map it in-app.
                                redirectUrl =
                                    deepLinkToNativePath(decoded.data.redirectUrl) ?? qrClaimUrl(redirectQrCode)
                            } else {
                                redirectUrl = qrClaimUrl(redirectQrCode)
                            }
                        } catch {
                            reportQrScanError(data)
                            redirectUrl = qrClaimUrl(redirectQrCode)
                        }
                    } else {
                        // An IRL request QR is `/<recipient>/<amount><token>?id=<uuid>`,
                        // which on native resolves to a route the static export doesn't
                        // ship — the router falls back to a full page load and the
                        // WebView lands on a localhost error page. Reuse the deep-link
                        // mapper so a scanned link routes exactly like the same link
                        // opened from a notification or an App Link.
                        redirectUrl = deepLinkToNativePath(path) ?? path
                    }

                    const safePath = sanitizeRedirectURL(redirectUrl)
                    if (!safePath) {
                        showModal(EModalType.UNRECOGNIZED)
                        return { success: true }
                    }
                    redirectUrl = safePath
                }
                break
            case EQrType.EVM_ADDRESS: {
                if (!isLoggedIn) {
                    // recipientPayUrl → web: /<addr> ([...recipient]); native: /send?recipient=<addr>
                    toConfirmUrl = recipientPayUrl(normalized)
                    break
                }
                // Verbatim, not `normalized`: lowercasing drops an EIP-55
                // checksum. The address names no network, so the user picks
                // one in the flow.
                const scanId = stashScannedDestination(scanned)
                if (!scanId) {
                    showModal(EModalType.QR_NOT_SUPPORTED)
                    return { success: true }
                }
                toConfirmUrl = withdrawScanEntryUrl(scanId)
                break
            }
            case EQrType.EIP_681:
                {
                    try {
                        const { address, chainId, amount, tokenSymbol, tokenAddress } = parseEip681(normalized)
                        if (isLoggedIn) {
                            // A request asks for an asset through an ERC-20 transfer or
                            // a native value; a plain `ethereum:` address asks for none.
                            // It is paid in that asset or refused, never in another one:
                            // the token has to be one the chain pays out, and an ERC-20
                            // request has to name the contract the withdrawal selects
                            // for that symbol. An unsupported chain, and any chain while
                            // the ops kill-switch is on, are refused the same way.
                            const asksForAsset = !!tokenAddress || amount !== undefined
                            const chainTokens =
                                asksForAsset && chainId
                                    ? (await getSupportedChainsAndTokens())[chainId]?.tokens
                                    : undefined
                            const requested = asksForAsset
                                ? withdrawTokenForRequest(chainTokens, { tokenSymbol, tokenAddress })
                                : undefined
                            const scanId =
                                asksForAsset && !requested
                                    ? null
                                    : stashScannedDestination(
                                          address,
                                          chainId,
                                          requested && {
                                              tokenSymbol: requested.symbol,
                                              tokenAddress: requested.address,
                                          }
                                      )
                            if (!scanId) {
                                showModal(EModalType.QR_NOT_SUPPORTED)
                                return { success: true }
                            }
                            toConfirmUrl = withdrawScanEntryUrl(scanId, { tokenSymbol: requested?.symbol, amount })
                            break
                        }
                        // build the recipient PATH (no leading slash), then route it
                        // through recipientPayUrl for native query-param compatibility.
                        let path = address
                        if (chainId) {
                            path += `@${chainId}`
                            if (tokenSymbol) {
                                path += `/`
                                if (amount) {
                                    path += `${amount}`
                                }
                                path += `${tokenSymbol}`
                            }
                        }
                        toConfirmUrl = recipientPayUrl(path)
                    } catch {
                        toast.error(t('qrScannerOverlay.eip681ParseError'))
                        reportQrScanError(data)
                    }
                }
                break
            // Before ENS and before the generic URL branch: a typed Argentine
            // alias is not a name to look up, it is a "scan the merchant QR"
            // answer. No resolver call is made for one.
            case EQrType.ARGENTINA_ALIAS: {
                showModal(EModalType.ARGENTINA_ALIAS)
                return { success: true }
            }
            case EQrType.ENS_NAME: {
                if (!isLoggedIn) {
                    if (!(await resolveEns(normalized))) {
                        showModal(EModalType.UNRECOGNIZED)
                        return { success: true }
                    }
                    toConfirmUrl = recipientPayUrl(normalized)
                    break
                }
                // The withdrawal starts on the wallet chain, and a name can hold
                // a different address per chain (ENSIP-11). The recipient step
                // resolves it again for every network the user picks.
                const resolvedAddress = await resolveEns(normalized, PEANUT_WALLET_CHAIN.id.toString())
                const scanId = resolvedAddress
                    ? stashScannedDestination(resolvedAddress, undefined, { name: normalized })
                    : null
                if (!scanId) {
                    showModal(EModalType.UNRECOGNIZED)
                    return { success: true }
                }
                toConfirmUrl = withdrawScanEntryUrl(scanId)
                break
            }
            case EQrType.MERCADO_PAGO:
            case EQrType.ARGENTINA_QR3:
            case EQrType.PIX:
                {
                    const timestamp = Date.now()
                    redirectUrl = `/qr-pay?qrCode=${encodeURIComponent(data)}&t=${timestamp}&type=${recognized}`
                    void offerPushPrompt(PUSH_PROMPT_TRIGGERS.QR_FIRST_SCAN)
                }
                break
            case EQrType.PIX_KEY:
                {
                    const url = pixKeyToQrPayUrl(data)
                    if (url) {
                        redirectUrl = url
                        void offerPushPrompt(PUSH_PROMPT_TRIGGERS.QR_FIRST_SCAN)
                    } else {
                        showModal(EModalType.UNRECOGNIZED)
                        return { success: true }
                    }
                }
                break
            case EQrType.PIX_RECURRING: {
                showModal(EModalType.PIX_RECURRING)
                return { success: true }
            }
            case EQrType.SOLANA_ADDRESS:
            case EQrType.TRON_ADDRESS: {
                // Both are supported withdrawal destinations, so the scan goes
                // into the crypto withdrawal flow with the address verbatim —
                // case is the address in base58. The address is handed over in
                // process, never in the URL: see stashScannedDestination. It
                // refuses the hand-off while the ops kill-switch is on, and the
                // notify-me path is the truth then. The chain ids are
                // CHAIN_REGISTRY selector ids — non-EVM
                // chains have a slug where EVM chains have a numeric chain id.
                const chainId = recognized === EQrType.SOLANA_ADDRESS ? 'solana' : 'tron'
                const scanId = stashScannedDestination(scanned, chainId)
                if (!scanId) {
                    showModal(EModalType.QR_NOT_SUPPORTED)
                    return { success: true }
                }
                toConfirmUrl = withdrawScanEntryUrl(scanId)
                break
            }
            case EQrType.BITCOIN_ONCHAIN:
            case EQrType.BITCOIN_INVOICE:
            case EQrType.XRP_ADDRESS: {
                showModal(EModalType.QR_NOT_SUPPORTED)
                return { success: true }
            }
            case EQrType.URL: {
                setRedirectTo(data)
                showModal(EModalType.EXTERNAL_URL)
                return { success: true }
            }
            default:
                showModal(EModalType.UNRECOGNIZED)
                break
        }

        if (redirectUrl) {
            const currentSearchParams = searchParams.toString()
            let currentFullPath = pathname
            currentFullPath = currentSearchParams ? `${currentFullPath}?${currentSearchParams}` : currentFullPath
            currentFullPath += window.location.hash

            if (
                currentFullPath === redirectUrl ||
                (redirectUrl.startsWith('/') && currentFullPath === redirectUrl.substring(1))
            ) {
                setIsQRScannerOpen(false)
            } else {
                router.push(redirectUrl)
                setIsQRScannerOpen(false)
            }
            return { success: true }
        }

        if (toConfirmUrl) {
            router.push(toConfirmUrl)
            setIsQRScannerOpen(false)
            return { success: true }
        }

        setIsQRScannerOpen(false)

        return {
            success: false,
            error: t('qrScannerOverlay.notPeanutUrl'),
        }
    }

    return (
        <>
            <QrResultModal
                visible={isModalOpen && !!modalContent}
                modalContent={modalContent}
                qrType={qrType}
                redirectTo={redirectTo}
                onClose={() => setIsModalOpen(false)}
                onScanAgain={() => {
                    setIsModalOpen(false)
                    setIsQRScannerOpen(true)
                }}
            />

            {isQRScannerOpen && (
                <>
                    <QRScanner
                        onScan={processQRCode}
                        onClose={() => setIsQRScannerOpen(false)}
                        onPermissionDenied={setIsCameraRecoveryOpen}
                        isOpen={true}
                        hidePix={!!pixBlock}
                    />
                    {/* z-[60] keeps this drawer above the QRScanner portal (z-50) —
                        which also puts it above the z-50 camera-permission recovery
                        sheet, so it clears out while that sheet is up */}
                    {!isCameraRecoveryOpen && (
                        <QRBottomDrawer
                            url={payUserUrl}
                            title={t('qrScannerOverlay.myQrTitle')}
                            text={t('qrScannerOverlay.myQrText')}
                            buttonText={t('qrScannerOverlay.myQrButtonText')}
                            className="z-[60]"
                            source={REFERRAL_SOURCES.SCANNER_MY_QR}
                        />
                    )}
                </>
            )}
        </>
    )
}
