import type { Metadata } from 'next'
import type { ArtKey } from './render/art'

/*
 * Social preview (Open Graph card) types. Plan and rulings: mono
 * projects/social-previews/architecture.md, section 1.2.
 *
 * PreviewSubject is what a page knows about its link; CardSpec is what gets
 * drawn. A CardSpec holds final display strings, never catalog keys, so the
 * image route needs no catalogs and the picture cannot disagree with the title.
 */

export const CARD_LOCALES = ['en', 'es-419', 'es-AR', 'pt-BR'] as const
export type CardLocale = (typeof CARD_LOCALES)[number]

/** page: public page cards (cached for a year); card: person cards (noindex, cached a day) */
export type Audience = 'page' | 'card'

export type Person = { name?: string; address?: string }
/** amount is a decimal string; currency an ISO code (USD for USD stablecoins) */
export type Money = { amount: string; currency: string }
type Started = { initiatorLocale?: string | null }

export type PreviewSubject =
    | ({
          kind: 'request'
          status: 'open' | 'closed'
          requester: Person
          asked?: Money
          received?: Money
          payers?: number
          note?: string
      } & Started)
    | ({
          kind: 'claim'
          status: 'open' | 'claimed' | 'cancelled'
          sender: Person
          amount?: Money
          sentOn?: string
      } & Started)
    | ({
          kind: 'receipt'
          verb: 'send' | 'request_payment' | 'qr_payment' | 'other'
          status: 'done' | 'pending' | 'failed'
          from?: Person
          to?: Person
          amount?: Money
          date?: string
      } & Started)
    | ({ kind: 'invite'; inviter: Person; badge?: { code: string; name: string; art: BadgeArtKey } } & Started)
    | ({ kind: 'profile'; person: Person } & Started)
    // the landing-page language rule, not the initiator's (ruling 5); card: the creator's own I2, in that language
    | { kind: 'creator'; username: string; locale: string; card?: CreatorCardInput }
    | { kind: 'merchant'; slug: string }
    | { kind: 'app' }
    | {
          kind: 'page'
          locale: string
          title: string
          description: string
          canonical?: string
          headline: string
          subline?: string
          card?: PageCardInput
      }
    | {
          kind: 'blog'
          locale: string
          title: string
          description: string
          canonical: string
          kicker?: string
          firstTag?: string
          date: string
          author: string
      }
    | { kind: 'default'; locale?: string; title?: string; description?: string }
    | { kind: 'unreadable' }

/**
 * What a page may say about its own headline card (plan section 2.3). Every
 * field is optional: without them the card comes from the headline and the
 * page type.
 */
export type PageCardInput = {
    chip?: string
    pre?: string
    kicker?: string
    line?: string
    /** the name to lift into Knerd (country, competitor, person) when it occurs in the headline */
    entity?: string
    art?: ArtKey
    photo?: ArtKey
}

export type SubjectKind = PreviewSubject['kind']
export type SubjectOf<K extends SubjectKind> = Extract<PreviewSubject, { kind: K }>

export type Ground = 'pink' | 'yellow' | 'sky' | 'green' | 'cream'

/** A Knerd lockup: a Montserrat label above a Knerd word (ruling 7) */
export type Lockup = { label: string; word: string }
/** One line of the receipt slip: a grey label, a value right-aligned */
export type Row = { label: string; value: string }

/** The art beside a headline: a country sticker with its flag (H1, H2), a logo disc (H3), or one image (H5, H9) */
export type HeadlineArt =
    | { kind: 'sticker-flag'; sticker?: ArtKey; flag?: ArtKey }
    | { kind: 'disc'; logo: ArtKey }
    | { kind: 'single'; art: ArtKey }

type Base = { v: 1; audience: Audience; locale: CardLocale; alt: string }
type InviteBody = { t: 'invite'; intro: string; word: string; tagline: [string, string]; cta: string }
export type InviteSpec = Base & InviteBody

/** A badge's art, by its file name on the API's badge art route (badge-art.ts) */
export type BadgeArtKey = `badge:${string}`

/** A merchant's photo or logo, by merchant slug (merchant-art.ts resolves it from src/data/merchants.ts) */
export type MerchantArtKey = `merchant:${string}:${'photo' | 'logo'}`

/** A creator card's art (I2): the paper ground, the creator's wordmark and their cut-out photo */
export type CreatorArt = { paper: ArtKey; wordmark: ArtKey; cutout: ArtKey }

/**
 * What a creator page says about its own card, in the page's language. It
 * arrives in the subject because only web-only code may read the creator
 * registry (eslint WEB_ONLY_FEATURE_IMPORT_RESTRICTION).
 */
export type CreatorCardInput = { title: string; art: CreatorArt; line: string; cta: string }

// One member per template. Each card PR adds its template here and to CARD_TEMPLATES.
export type CardSpec = Base &
    (
        | { t: 'default'; lines: [Lockup, Lockup] } // D-A
        // H1 H2 H3 H5 H9; size is the fitted Knerd size of the kicker
        | {
              t: 'headline'
              ground: Ground
              chip: string
              pre?: string
              kicker: string
              size: number
              line?: string
              art?: HeadlineArt
              footer: string
          }
        | { t: 'compare'; chip: string; left: string; vs: string; right: string; line: string; footer: string } // H4
        | { t: 'number'; chip: string; number: string; line: string; flag?: ArtKey; footer: string } // H6
        | { t: 'story'; chip: string; kicker: string; line: string; photo: ArtKey; footer: string } // H7
        | { t: 'help'; chip: string; title: string; footer: string } // H8
        | { t: 'plain'; ground: Ground; title: string; footer: string } // H10
        | { t: 'blog'; ground: Ground; chip: string; kicker?: string; title: string; art: ArtKey; meta: string } // B-A
        | { t: 'app'; intro: string; kicker: [string, string]; footer: string } // I5
        | { t: 'profile'; lead: string; name: string; with: string } // P
        | InviteBody // I1
        | {
              t: 'badge'
              badgeArt: BadgeArtKey
              kicker: [string, string]
              badgeName: string
              line: string
              cta: string
              /** drawn instead when the badge art cannot be fetched */
              fallback: InviteSpec
          } // I4
        | { t: 'creator'; art: CreatorArt; line: string; cta: string } // I2
        // the Knerd word arrives in the spec, as on I1: templates hold no text
        | { t: 'merchant'; name: string; word: string; photo?: ArtKey; logo?: ArtKey; line: string } // I3
        | { t: 'claim'; kicker: string; intro: string; amount: string; cta: string } // M3
        | { t: 'closed'; title: string; line: string; cta: string } // M4 and every closed state
        | { t: 'receipt'; rows: [Row, Row, Row]; totalLabel: string; total: string; paid: string } // T2
        | { t: 'request'; intro: string; amount: string; note?: string; cta: string; ctaSub: string } // M1
        | { t: 'pot'; intro: string; amount: string; goal?: string; progress?: number; payers: string; cta: string } // M2
    )

/** Runtime list of template ids, for the shape check on an opened token. The Record type keeps it complete. */
export const CARD_TEMPLATES: Record<CardSpec['t'], true> = {
    default: true,
    headline: true,
    compare: true,
    number: true,
    story: true,
    help: true,
    plain: true,
    blog: true,
    app: true,
    profile: true,
    invite: true,
    badge: true,
    creator: true,
    merchant: true,
    claim: true,
    closed: true,
    receipt: true,
    request: true,
    pot: true,
}

export type CardResult = {
    spec: CardSpec
    title: string
    description: string
    ogType: 'website' | 'article'
    /** article:published_time and article:author, for blog posts */
    article?: { publishedTime?: string; authors: string[] }
}

export type SocialPreview = Pick<Metadata, 'title' | 'description' | 'openGraph' | 'twitter'>
