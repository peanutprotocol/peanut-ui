'use client'

/**
 * The gate before the first ID check, one state per page load: `/dev/kyc-gate?state=<id>`; no `state` lists
 * the ids. Loaded behind DEV_TOOLS_ENABLED with a dynamic import, as /dev/surfaces is, so a production build
 * carries none of it.
 */

import dynamic from 'next/dynamic'
import { notFound } from 'next/navigation'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'

const KycGatePreview = DEV_TOOLS_ENABLED ? dynamic(() => import('@/dev/kyc-gate/KycGatePreview')) : null

export default function DevKycGatePage() {
    if (!KycGatePreview) notFound()
    return <KycGatePreview />
}
