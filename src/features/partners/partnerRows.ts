import { CONCEPT_ICONS, type Concept } from '@/components/0_Bruddle/conceptIcons'
import type { ProviderId } from '@/types/provider.types'

/**
 * What each partner's row on the partners screen shows: the concept icon, and the key under
 * `partners.row` for its title (what the partner does) and its line (who it is and where it is
 * licensed). The legal details stay in the provider registry and its sheet.
 */
type PartnerCopy =
    | 'mantecaAr'
    | 'mantecaBr'
    | 'aveniaBr'
    | 'bridgeUs'
    | 'bridgeEea'
    | 'bridgeRow'
    | 'bridge'
    | 'thirdNational'
    | 'rhino'

export const PARTNER_ROWS: Record<ProviderId, { concept: Concept; copy: PartnerCopy }> = {
    'manteca-ar': { concept: 'qrPay', copy: 'mantecaAr' },
    'manteca-br': { concept: 'pix', copy: 'mantecaBr' },
    'avenia-br': { concept: 'pix', copy: 'aveniaBr' },
    'bridge-us': { concept: 'bank', copy: 'bridgeUs' },
    'bridge-eea': { concept: 'bank', copy: 'bridgeEea' },
    'bridge-row': { concept: 'bank', copy: 'bridgeRow' },
    bridge: { concept: 'bank', copy: 'bridge' },
    'third-national': { concept: 'card', copy: 'thirdNational' },
    rhino: { concept: 'crypto', copy: 'rhino' },
}

export const partnerIcon = (id: ProviderId) => CONCEPT_ICONS[PARTNER_ROWS[id].concept]
