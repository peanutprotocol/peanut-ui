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
    | ({ kind: 'invite'; inviter: Person; badge?: { code: string; name: string } } & Started)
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

type Base = { v: 1; audience: Audience; locale: CardLocale; alt: string }

/** A badge's committed art, by badge code (render/art.ts resolves it) */
export type BadgeArtKey = `badge:${string}`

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
        | { t: 'invite'; intro: string; word: string; tagline: [string, string]; cta: string } // I1
        | {
              t: 'badge'
              badgeArt: BadgeArtKey
              kicker: [string, string]
              badgeName: string
              line: string
              cta: string
          } // I4
        | { t: 'creator'; art: CreatorArt; line: string; cta: string } // I2
        // the Knerd word arrives in the spec, as on I1: templates hold no text
        | { t: 'merchant'; name: string; word: string; photo?: ArtKey; logo?: ArtKey; line: string } // I3
    )

/** Runtime list of template ids, for the shape check on an opened token. The Record type keeps it complete. */
export const CARD_TEMPLATES: Record<CardSpec['t'], true> = {
    default: true,
    invite: true,
    badge: true,
    creator: true,
    merchant: true,
}

export type CardResult = {
    spec: CardSpec
    title: string
    description: string
    ogType: 'website' | 'article'
}

export type SocialPreview = Pick<Metadata, 'title' | 'description' | 'openGraph' | 'twitter'>
