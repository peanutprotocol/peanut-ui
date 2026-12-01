// Store listing text (names, subtitles, descriptions, keywords) comes from one
// place: mono content/store-listings/{ios,play}/*.md. This module reads those
// files and pushes them to App Store Connect and Google Play. The process and the
// file format are documented in mono skills/appstore-assets/SKILL.md (Texts).
//
// File format: YAML front matter with flat `key: "value"` lines, then one fenced
// block that is the full description, byte for byte. Nothing outside the fence is
// uploaded. Play files with `custom_listing_country` are custom store listings,
// which have no API; mono's prod-watch store-listings check compares them instead.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Store limits, in characters.
export const IOS_LIMITS = { name: 30, subtitle: 30, keywords: 100, promotionalText: 170, description: 4000 }
export const PLAY_LIMITS = { title: 30, shortDescription: 80, fullDescription: 4000 }

// Only flat scalar lines are read; nested blocks (limits, generated_from) are skipped.
function parseFrontMatter(text) {
    const fields = {}
    for (const line of text.split('\n')) {
        const match = /^([a-z_]+):\s*(.*)$/.exec(line)
        if (!match || match[2] === '') continue
        const raw = match[2].trim()
        fields[match[1]] = raw.startsWith('"') ? JSON.parse(raw) : raw
    }
    return fields
}

export function parseListing(text, file = 'listing') {
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)
    if (!front) throw new Error(`${file}: no front matter`)
    const fences = [...text.slice(front[0].length).matchAll(/^```[^\n]*\n([\s\S]*?)\n```$/gm)]
    if (fences.length !== 1) throw new Error(`${file}: expected one fenced description block, found ${fences.length}`)
    return { ...parseFrontMatter(front[1]), description: fences[0][1] }
}

function readDir(dir) {
    return readdirSync(dir)
        .filter((name) => name.endsWith('.md'))
        .sort()
        .map((name) => ({ file: name, ...parseListing(readFileSync(join(dir, name), 'utf8'), name) }))
}

function checkLimits(listing, limits, label) {
    for (const [field, max] of Object.entries(limits)) {
        const value = listing[field]
        if (value !== undefined && [...value].length > max) {
            throw new Error(`${label} ${field} is ${[...value].length} characters; the store limit is ${max}`)
        }
    }
}

// { locale: { name, subtitle, keywords, promotionalText, description } }, keyed by App Store locale.
export function readIosListings(root) {
    const out = {}
    for (const l of readDir(join(root, 'ios'))) {
        const listing = {
            name: l.name,
            subtitle: l.subtitle,
            keywords: l.keywords,
            promotionalText: l.promotional_text,
            description: l.description,
        }
        for (const key of Object.keys(listing)) if (listing[key] === undefined) delete listing[key]
        checkLimits(listing, IOS_LIMITS, `ios/${l.file}`)
        out[l.locale] = listing
    }
    return out
}

// { language: { title, shortDescription, fullDescription } } for the Play main listing only.
export function readPlayListings(root) {
    const out = {}
    for (const l of readDir(join(root, 'play'))) {
        if (l.custom_listing_country) continue
        const listing = { title: l.title, shortDescription: l.short_description, fullDescription: l.description }
        checkLimits(listing, PLAY_LIMITS, `play/${l.file}`)
        out[l.console_language] = listing
    }
    return out
}

// The fields where mono differs from the live value. A field mono lacks is left alone.
export function fieldChanges(live, mono) {
    return Object.keys(mono)
        .filter((field) => (live?.[field] ?? '') !== mono[field])
        .map((field) => ({ field, from: live?.[field] ?? '', to: mono[field] }))
}

function preview(value) {
    const flat = value.replace(/\n/g, '⏎')
    return flat.length > 100 ? `${flat.slice(0, 100)}… (${[...value].length} chars)` : JSON.stringify(value)
}

export function formatChanges(label, changes) {
    if (changes.length === 0) return [`${label}: matches mono`]
    return changes.map(({ field, from, to }) => `${label} ${field}: ${preview(from)} → ${preview(to)}`)
}

// ---------- App Store Connect ----------

const IOS_INFO_FIELDS = ['name', 'subtitle']
const IOS_VERSION_FIELDS = ['keywords', 'promotionalText', 'description']

// App infos Apple still accepts edits on; the live one is READY_FOR_DISTRIBUTION.
const EDITABLE_INFO_STATES = new Set(['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'READY_FOR_REVIEW'])

function pick(object, fields) {
    return Object.fromEntries(fields.filter((f) => object[f] !== undefined).map((f) => [f, object[f]]))
}

function infoState(info) {
    return info.attributes.state ?? info.attributes.appStoreState
}

// Diffs (and unless dryRun, pushes) the mono listing onto the editable app info and
// the given App Store version. `asc(method, path, body)` is the signed request.
// Returns the change lines. Live locales that mono lacks are reported, not touched.
export async function syncIosListing({ asc, appId, versionId, listings, dryRun, log }) {
    const infos = await asc('GET', `/v1/apps/${appId}/appInfos`)
    const info = infos.data.find((i) => EDITABLE_INFO_STATES.has(infoState(i)))
    if (!info) {
        const states = infos.data.map(infoState).join(', ')
        throw new Error(`no editable App Store app info (states: ${states}); cancel the open review first`)
    }
    const infoLocs = (await asc('GET', `/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`)).data
    // No version yet (a dry run before the version exists): every version field is new.
    const versionLocs = versionId
        ? (await asc('GET', `/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations?limit=50`)).data
        : []
    const lines = []
    for (const live of new Set([...infoLocs, ...versionLocs].map((l) => l.attributes.locale))) {
        if (!listings[live]) lines.push(`ios ${live}: live locale not in mono; left unchanged`)
    }
    for (const [locale, mono] of Object.entries(listings)) {
        const targets = [
            { fields: IOS_INFO_FIELDS, live: infoLocs, type: 'appInfoLocalizations', parent: ['appInfo', info.id] },
            {
                fields: IOS_VERSION_FIELDS,
                live: versionLocs,
                type: 'appStoreVersionLocalizations',
                parent: ['appStoreVersion', versionId],
            },
        ]
        for (const { fields, live, type, parent } of targets) {
            const existing = live.find((l) => l.attributes.locale === locale)
            const wanted = pick(mono, fields)
            const changes = fieldChanges(existing?.attributes, wanted)
            const label = `ios ${locale}${existing ? '' : ' (new locale)'}`
            lines.push(...formatChanges(label, changes))
            if (dryRun || changes.length === 0) continue
            const attributes = Object.fromEntries(changes.map((c) => [c.field, c.to]))
            if (existing) {
                await asc('PATCH', `/v1/${type}/${existing.id}`, { data: { type, id: existing.id, attributes } })
            } else {
                await asc('POST', `/v1/${type}`, {
                    data: {
                        type,
                        attributes: { locale, ...attributes },
                        relationships: { [parent[0]]: { data: { type: `${parent[0]}s`, id: parent[1] } } },
                    },
                })
            }
        }
    }
    for (const line of lines) log(line)
    return lines
}

// ---------- Google Play ----------

// Diffs (and unless dryRun, writes into the open edit) the Play main listing.
// `play(method, path, body)` is relative to the app. The caller commits the edit.
export async function syncPlayListing({ play, editId, listings, dryRun, log }) {
    const live = (await play('GET', `/edits/${editId}/listings`)).listings ?? []
    const lines = []
    for (const l of live) {
        if (!listings[l.language]) lines.push(`play ${l.language}: live language not in mono; left unchanged`)
    }
    let changed = 0
    for (const [language, mono] of Object.entries(listings)) {
        const existing = live.find((l) => l.language === language)
        const changes = fieldChanges(existing, mono)
        lines.push(...formatChanges(`play ${language}${existing ? '' : ' (new language)'}`, changes))
        if (dryRun || changes.length === 0) continue
        await play('PATCH', `/edits/${editId}/listings/${language}`, { language, ...mono })
        changed += 1
    }
    for (const line of lines) log(line)
    return changed
}
