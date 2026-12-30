import { type ComponentType, type FC, type SVGProps } from 'react'
import { twMerge } from '@/utils/tw'
import type { LucideIcon } from 'lucide-react'
import {
    AlertCircle,
    FileText,
    AlertTriangle,
    ArrowDown,
    ArrowDownLeft,
    ArrowLeftRight,
    ArrowRightLeft,
    ArrowUp,
    ArrowUpRight,
    Award,
    Ban,
    Banknote,
    Bell,
    Bug,
    Camera,
    Check,
    CircleCheck,
    CircleHelp,
    CircleMinus,
    CirclePlus,
    Clipboard,
    Clock,
    Coins,
    ContactRound,
    Copy,
    CreditCard,
    ChevronDown,
    Pencil,
    ChevronRight,
    ChevronUp,
    Dice5,
    DollarSign,
    Download,
    ExternalLink,
    Eye,
    EyeOff,
    Gauge,
    Gift,
    Globe,
    History,
    Hourglass,
    HouseHeart,
    Image as ImageIcon,
    Info,
    Landmark,
    Link as LinkIcon,
    LogOut,
    Lock,
    Mail,
    Maximize2,
    Menu,
    MessageCircleQuestionMark,
    MoreHorizontal,
    Paperclip,
    Plus,
    Power,
    QrCode,
    RectangleEllipsis,
    Snowflake,
    RefreshCw,
    ScanFace,
    Search,
    Share,
    Shield,
    ShieldCheck,
    Smartphone,
    Smile,
    Star,
    SwitchCamera,
    Tag,
    Trash2,
    Trophy,
    Undo,
    Unlink,
    UploadCloud,
    User,
    UserPlus,
    Users,
    Wallet,
    X,
} from 'lucide-react'
import { DocsIcon } from './docs'
import { TxnOffIcon } from './txn-off'
import { WalletCancelIcon } from './wallet-cancel'
import { InviteHeartIcon } from './invite-heart'
import { BulbIcon } from './bulb'
import { AppleLogoIcon, GooglePlayIcon } from './store-brands'
import { DoubleCheckIcon } from './double-check'

export type IconName =
    | 'alert'
    | 'arrow-down'
    | 'arrow-down-left'
    | 'arrow-up'
    | 'arrow-up-right'
    | 'arrow-exchange'
    | 'bank'
    | 'bell'
    | 'bug'
    | 'camera'
    | 'camera-flip'
    | 'check'
    | 'chevron-right'
    | 'chevron-up'
    | 'copy'
    | 'check-circle'
    | 'plus-circle'
    | 'minus-circle'
    | 'meter'
    | 'pin-field'
    | 'snowflake'
    | 'cancel'
    | 'ban'
    | 'dice'
    | 'download'
    | 'double-check'
    | 'eye'
    | 'eye-slash'
    | 'exchange'
    | 'expand'
    | 'fees'
    | 'gift'
    | 'home'
    | 'peanut-support'
    | 'search'
    | 'txn-off'
    | 'wallet'
    | 'wallet-cancel'
    | 'wallet-outline'
    | 'currency'
    | 'coins'
    | 'achievements'
    | 'link'
    | 'link-slash'
    | 'logout'
    | 'mail'
    | 'paperclip'
    | 'scan-face'
    | 'smile'
    | 'star'
    | 'user'
    | 'share'
    | 'user-plus'
    | 'qr-code'
    | 'history'
    | 'docs'
    | 'file-text'
    | 'error'
    | 'clip'
    | 'info'
    | 'info-filled'
    | 'external-link'
    | 'plus'
    | 'switch'
    | 'mobile-install'
    | 'retry'
    | 'badge'
    | 'user-id'
    | 'clock'
    | 'dollar'
    | 'success'
    | 'pending'
    | 'processing'
    | 'failed'
    | 'chevron-down'
    | 'shield'
    | 'question-mark'
    | 'trophy'
    | 'invite-heart'
    | 'lock'
    | 'users'
    | 'globe-lock'
    | 'globe'
    | 'bulb'
    | 'apple-logo'
    | 'google-play'
    | 'undo'
    | 'upload-cloud'
    | 'image'
    | 'alert-filled'
    | 'paste'
    | 'credit-card'
    | 'edit'
    | 'menu'
    | 'more-horizontal'
    | 'trash'
export interface IconProps extends SVGProps<SVGSVGElement> {
    name: IconName
    size?: number | string
}

// Inline style beats tailwind.config.js `.btn svg { fill: inherit }` which otherwise
// forces black fill on icons inside buttons and collapses open-curve Lucide paths
// (refresh, logout, chevron) into blobs. Class-level CSS can't win on specificity.
const FILL_NONE = { fill: 'none' } as const
// filled glyphs: fill the outer shape with currentColor and knock the inner
// marks out in the surface color — plain fill:currentColor floods the whole
// 24px grid into a solid blob because Lucide inner marks are strokes.
const FILL_CURRENT = { fill: 'currentColor', stroke: 'var(--color-background-default, #fff)' } as const

// Tighter viewBox for icons whose Lucide artwork is small relative to the
// 24x24 grid (notably arrows: coords 7-17 = ~41% fill). Cropping the empty
// padding boosts the rendered glyph to match MUI's optical weight without
// changing layout. Strokes near the edge are unaffected because Lucide
// composes those icons with internal padding.
const VIEWBOX_BOOST: Record<string, string> = {
    'arrow-up-right': '2 2 20 20',
    'arrow-down-left': '2 2 20 20',
    'arrow-up': '2 2 20 20',
    'arrow-down': '2 2 20 20',
    'arrow-exchange': '2 2 20 20',
    exchange: '2 2 20 20',
    'qr-code': '2 2 20 20',
}

// Lucide draws every icon with stroke-width 2 on a 24-unit grid. stroke-width is
// in user units, so cropping the viewBox above scaled the stroke up with the
// artwork — a boosted arrow rendered a 2.4px stroke next to the 2px `plus` on
// the same home row. Scale the stroke back by the crop factor so the glyph keeps
// the boost and the weight stays uniform across the set.
const BASE_VIEWBOX = 24
const BASE_STROKE = 2

const boostedStrokeWidth = (viewBox: string): number => {
    const span = Number(viewBox.split(' ')[2])
    return (BASE_STROKE * span) / BASE_VIEWBOX
}

const LucideWrapper: FC<
    {
        Icon: LucideIcon
        transformClassName?: string
        filled?: boolean
        boostKey?: keyof typeof VIEWBOX_BOOST
    } & SVGProps<SVGSVGElement>
> = ({ Icon, transformClassName, filled, fill, className, width, height, style, boostKey, strokeWidth, ...rest }) => {
    // 'custom-size' opts every Lucide icon out of the global `.btn svg:not(.custom-size) { @apply icon-18 }`
    // rule in tailwind.config.js. That rule forced legacy MUI icons to 18px when nested in a .btn — Lucide
    // already carries width/height attributes, so the global rule fights its own size and collapses the SVG
    // (the 12x18 / 12x56 widths we saw on the QR center button). Carrying the class everywhere keeps the
    // call site's `size={N}` honored regardless of where the icon ends up rendering.
    const mergedClassName = twMerge('custom-size', transformClassName, className) || undefined
    const color = fill ? (fill as string) : undefined
    const baseStyle = filled ? FILL_CURRENT : FILL_NONE
    const mergedStyle = style ? { ...baseStyle, ...style } : baseStyle
    const viewBox = boostKey ? VIEWBOX_BOOST[boostKey] : undefined
    const mergedStrokeWidth = strokeWidth ?? (viewBox ? boostedStrokeWidth(viewBox) : undefined)

    // CR-flagged: collapsing `width ?? height` into a single Lucide `size`
    // prop drops non-square sizing. Lucide accepts `width` + `height`
    // independently — pass both through so explicit overrides land.
    return (
        <Icon
            {...rest}
            width={width}
            height={height}
            color={color}
            className={mergedClassName}
            style={mergedStyle}
            {...(viewBox ? { viewBox } : {})}
            {...(mergedStrokeWidth !== undefined ? { strokeWidth: mergedStrokeWidth } : {})}
        />
    )
}

const iconComponents: Record<IconName, ComponentType<SVGProps<SVGSVGElement>>> = {
    'arrow-down': (props) => <LucideWrapper Icon={ArrowDown} boostKey="arrow-down" {...props} />,
    'arrow-down-left': (props) => <LucideWrapper Icon={ArrowDownLeft} boostKey="arrow-down-left" {...props} />,
    'arrow-up': (props) => <LucideWrapper Icon={ArrowUp} boostKey="arrow-up" {...props} />,
    'arrow-up-right': (props) => <LucideWrapper Icon={ArrowUpRight} boostKey="arrow-up-right" {...props} />,
    'arrow-exchange': (props) => <LucideWrapper Icon={ArrowRightLeft} boostKey="arrow-exchange" {...props} />,
    bank: (props) => <LucideWrapper Icon={Landmark} {...props} />,
    bell: (props) => <LucideWrapper Icon={Bell} {...props} />,
    bug: (props) => <LucideWrapper Icon={Bug} {...props} />,
    badge: (props) => <LucideWrapper Icon={ShieldCheck} {...props} />,
    camera: (props) => <LucideWrapper Icon={Camera} {...props} />,
    'camera-flip': (props) => <LucideWrapper Icon={SwitchCamera} {...props} />,
    check: (props) => <LucideWrapper Icon={Check} {...props} />,
    'chevron-right': (props) => <LucideWrapper Icon={ChevronRight} {...props} />,
    'chevron-up': (props) => <LucideWrapper Icon={ChevronUp} {...props} />,
    download: (props) => <LucideWrapper Icon={Download} {...props} />,
    dollar: (props) => <LucideWrapper Icon={DollarSign} {...props} />,
    'double-check': DoubleCheckIcon,
    eye: (props) => <LucideWrapper Icon={Eye} {...props} />,
    'eye-slash': (props) => <LucideWrapper Icon={EyeOff} {...props} />,
    exchange: (props) => <LucideWrapper Icon={ArrowLeftRight} boostKey="exchange" {...props} />,
    expand: (props) => <LucideWrapper Icon={Maximize2} {...props} />,
    fees: (props) => <LucideWrapper Icon={Tag} {...props} />,
    gift: (props) => <LucideWrapper Icon={Gift} {...props} />,
    home: (props) => <LucideWrapper Icon={HouseHeart} {...props} />,
    'peanut-support': (props) => <LucideWrapper Icon={MessageCircleQuestionMark} {...props} />,
    search: (props) => <LucideWrapper Icon={Search} {...props} transformClassName="scale-x-[-1]" />,
    wallet: (props) => <LucideWrapper Icon={Wallet} {...props} />,
    'wallet-cancel': WalletCancelIcon,
    'wallet-outline': (props) => <LucideWrapper Icon={Wallet} {...props} />,
    currency: (props) => <LucideWrapper Icon={Banknote} {...props} />,
    coins: (props) => <LucideWrapper Icon={Coins} {...props} />,
    achievements: (props) => <LucideWrapper Icon={Award} {...props} />,
    link: (props) => <LucideWrapper Icon={LinkIcon} {...props} />,
    'link-slash': (props) => <LucideWrapper Icon={Unlink} {...props} />,
    logout: (props) => <LucideWrapper Icon={LogOut} {...props} />,
    mail: (props) => <LucideWrapper Icon={Mail} {...props} />,
    paperclip: (props) => <LucideWrapper Icon={Paperclip} {...props} />,
    'scan-face': (props) => <LucideWrapper Icon={ScanFace} {...props} />,
    smile: (props) => <LucideWrapper Icon={Smile} {...props} />,
    user: (props) => <LucideWrapper Icon={User} {...props} />,
    share: (props) => <LucideWrapper Icon={Share} {...props} />,
    star: (props) => <LucideWrapper Icon={Star} {...props} />,
    'user-plus': (props) => <LucideWrapper Icon={UserPlus} {...props} />,
    copy: (props) => <LucideWrapper Icon={Copy} {...props} />,
    dice: (props) => <LucideWrapper Icon={Dice5} {...props} />,
    cancel: (props) => <LucideWrapper Icon={X} {...props} />,
    ban: (props) => <LucideWrapper Icon={Ban} {...props} />,
    'qr-code': (props) => <LucideWrapper Icon={QrCode} boostKey="qr-code" {...props} />,
    history: (props) => <LucideWrapper Icon={History} {...props} />,
    error: (props) => <LucideWrapper Icon={AlertCircle} {...props} />,
    clip: (props) => <LucideWrapper Icon={Paperclip} {...props} />,
    info: (props) => <LucideWrapper Icon={Info} {...props} />,
    'external-link': (props) => <LucideWrapper Icon={ExternalLink} {...props} />,
    'info-filled': (props) => <LucideWrapper Icon={Info} {...props} filled />,
    plus: (props) => <LucideWrapper Icon={Plus} {...props} />,
    alert: (props) => <LucideWrapper Icon={AlertTriangle} {...props} />,
    switch: (props) => <LucideWrapper Icon={Power} {...props} />,
    'check-circle': (props) => <LucideWrapper Icon={CircleCheck} {...props} />,
    'mobile-install': (props) => <LucideWrapper Icon={Smartphone} {...props} />,
    retry: (props) => <LucideWrapper Icon={RefreshCw} {...props} />,
    'user-id': (props) => <LucideWrapper Icon={ContactRound} {...props} />,
    clock: (props) => <LucideWrapper Icon={Clock} {...props} />,
    success: (props) => <LucideWrapper Icon={Check} {...props} />,
    pending: (props) => <LucideWrapper Icon={Hourglass} {...props} />,
    processing: (props) => <LucideWrapper Icon={RefreshCw} {...props} />,
    failed: (props) => <LucideWrapper Icon={AlertCircle} {...props} />,
    'chevron-down': (props) => <LucideWrapper Icon={ChevronDown} {...props} />,
    'question-mark': (props) => <LucideWrapper Icon={CircleHelp} {...props} />,
    shield: (props) => <LucideWrapper Icon={Shield} {...props} />,
    trophy: (props) => <LucideWrapper Icon={Trophy} {...props} />,
    lock: (props) => <LucideWrapper Icon={Lock} {...props} />,
    users: (props) => <LucideWrapper Icon={Users} {...props} />,
    'globe-lock': (props) => <LucideWrapper Icon={Globe} {...props} />,
    globe: (props) => <LucideWrapper Icon={Globe} {...props} />,
    'plus-circle': (props) => <LucideWrapper Icon={CirclePlus} {...props} />,
    'minus-circle': (props) => <LucideWrapper Icon={CircleMinus} {...props} />,
    meter: (props) => <LucideWrapper Icon={Gauge} {...props} />,
    'pin-field': (props) => <LucideWrapper Icon={RectangleEllipsis} {...props} />,
    snowflake: (props) => <LucideWrapper Icon={Snowflake} {...props} />,
    // custom icons (unchanged)
    'txn-off': TxnOffIcon,
    docs: DocsIcon,
    // DocsIcon is drawn heavier than the Lucide set; a menu row beside Lucide icons takes this one
    'file-text': (props) => <LucideWrapper Icon={FileText} {...props} />,
    bulb: BulbIcon,
    'apple-logo': AppleLogoIcon,
    'google-play': GooglePlayIcon,
    undo: (props) => <LucideWrapper Icon={Undo} {...props} />,
    'upload-cloud': (props) => <LucideWrapper Icon={UploadCloud} {...props} />,
    image: (props) => <LucideWrapper Icon={ImageIcon} {...props} />,
    'invite-heart': InviteHeartIcon,
    'alert-filled': (props) => <LucideWrapper Icon={AlertTriangle} {...props} filled />,
    paste: (props) => <LucideWrapper Icon={Clipboard} {...props} />,
    'credit-card': (props) => <LucideWrapper Icon={CreditCard} {...props} />,
    edit: (props) => <LucideWrapper Icon={Pencil} {...props} />,
    menu: (props) => <LucideWrapper Icon={Menu} {...props} />,
    'more-horizontal': (props) => <LucideWrapper Icon={MoreHorizontal} {...props} />,
    trash: (props) => <LucideWrapper Icon={Trash2} {...props} />,
}

// MUI → Lucide sizing legacy.
//
// Pre-migration, every <Icon> was a MUI SvgIcon. MUI emotion-injects
//   .MuiSvgIcon-root { width: 1em; height: 1em }
//   .MuiSvgIcon-fontSizeMedium { font-size: 1.5rem }
// at runtime, after Tailwind's static stylesheet. Same specificity, later
// in the cascade → MUI's rules silently clamped every icon to 24×24
// regardless of `h-X w-X` / `size-X` / `size={N>24}` written at the call
// site. Lucide ships no such clamp, so call sites that wrote h-8 / h-12 /
// size={32} suddenly render at their stated size — visibly bigger than prod.
//
// Convention going forward (locked in by the 2026-05-12 audit):
//   - The default `size = 24` here matches the old MUI clamp ceiling.
//   - Call sites that need a different size pass `size={N}` explicitly.
//   - Don't reintroduce Tailwind `h-X w-X` to size icons — pass `size` so
//     the rendered width/height attrs and the visual size agree, and the
//     sizing is local to the call site rather than dependent on a global
//     CSS rule.
//   - Open question for a later pass: are there icons we *want* larger
//     than MUI's old 24px ceiling? Right now we standardise on 24 for
//     parity with prod; the design call to upsize specific icons (eye,
//     back chevrons, etc) can come later. See PR #1972 for the audit.
export const Icon: FC<IconProps> = ({ name, size = 24, width, height, className, ...props }) => {
    const IconComponent = iconComponents[name]

    // 'custom-size' opts out of the global `.btn svg:not(.custom-size) { @apply icon-18 }` rule
    // in tailwind.config.js — see LucideWrapper for the full explanation. We add it at this
    // outer layer too so custom-icon components (txn-off, docs, etc.) that bypass LucideWrapper
    // also get the bypass.
    const mergedClassName = twMerge('custom-size', className) || undefined

    if (!IconComponent) {
        console.warn(`Icon "${name}" not found`)
        return null
    }

    // `??` not `||` so explicit `width={0}` / `height={0}` would still pass
    // through (defensive — `0` is unlikely but the operator was wrong before).
    return <IconComponent width={width ?? size} height={height ?? size} className={mergedClassName} {...props} />
}
