import { readFileSync } from 'node:fs'
import path from 'node:path'

/*
 * One Montserrat family with several weights, not one family name per weight.
 * Satori reads static TTFs only and draws a missing weight at the nearest one,
 * without faux bold. The cards use 600, 700 and 800 (plan section 1.5).
 */
const FONT_FILES = [
    { name: 'Knerd Filled', file: 'knerd-filled.ttf', weight: 400 },
    { name: 'Knerd Outline', file: 'knerd-outline.ttf', weight: 400 },
    { name: 'Montserrat', file: 'montserrat-semibold.ttf', weight: 600 },
    { name: 'Montserrat', file: 'montserrat-bold.ttf', weight: 700 },
    { name: 'Montserrat', file: 'montserrat-extrabold.ttf', weight: 800 },
] as const

export type CardFont = {
    name: string
    data: ArrayBuffer
    weight: (typeof FONT_FILES)[number]['weight']
    style: 'normal'
}

let fonts: CardFont[] | null = null

/** Read once per server instance. */
export function cardFonts(): CardFont[] {
    fonts ??= FONT_FILES.map(({ name, file, weight }) => {
        const bytes = readFileSync(path.join(process.cwd(), 'src', 'assets', 'fonts', file))
        const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        return { name, data, weight, style: 'normal' as const }
    })
    return fonts
}
