import type { Metadata } from 'next'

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
    | ({ kind: 'invite'; inviter: Person; badge?: { code: string; name: string } } & Started)
    | ({ kind: 'profile'; person: Person } & Started)
    // the landing-page language rule, not the initiator's (ruling 5)
    | { kind: 'creator'; username: string; locale: string }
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

export type SubjectKind = PreviewSubject['kind']
export type SubjectOf<K extends SubjectKind> = Extract<PreviewSubject, { kind: K }>

/** A Knerd lockup: a Montserrat label above a Knerd word (ruling 7) */
export type Lockup = { label: string; word: string }
/** One line of the receipt slip: a grey label, a value right-aligned */
export type Row = { label: string; value: string }

type Base = { v: 1; audience: Audience; locale: CardLocale; alt: string }

// One member per template. Each card PR adds its template here and to CARD_TEMPLATES.
export type CardSpec = Base &
    (
        | { t: 'default'; lines: [Lockup, Lockup] } // D-A
        | { t: 'profile'; lead: string; name: string; with: string } // P
        | { t: 'claim'; kicker: string; intro: string; amount: string; cta: string } // M3
        | { t: 'closed'; title: string; line: string; cta: string } // M4 and every closed state
        | { t: 'receipt'; rows: [Row, Row, Row]; totalLabel: string; total: string; paid: string } // T2
        | { t: 'request'; intro: string; amount: string; note?: string; cta: string; ctaSub: string } // M1
        | { t: 'pot'; intro: string; amount: string; goal?: string; progress?: number; payers: string; cta: string } // M2
    )

/** Runtime list of template ids, for the shape check on an opened token. The Record type keeps it complete. */
export const CARD_TEMPLATES: Record<CardSpec['t'], true> = {
    default: true,
    profile: true,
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
}

export type SocialPreview = Pick<Metadata, 'title' | 'description' | 'openGraph' | 'twitter'>
