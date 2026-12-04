'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import Loading from '@/components/Global/Loading'

/**
 * A retired route that still arrives from outside the app: push and email deep
 * links already delivered, shared links and native builds. It replaces itself
 * with `to` and keeps the query (`?open=residence`, `?step=…&provider=…`), merged
 * into any query `to` carries.
 *
 * The redirect runs on the client because the native static export cannot
 * render a server redirect that reads searchParams.
 */
export default function RouteAlias({
    to,
    queryRedirect,
}: {
    /** null waits: the target depends on data still loading */
    to: string | null
    queryRedirect?: { key: string; value: string; to: string }
}) {
    const router = useRouter()
    useEffect(() => {
        if (to === null) return
        // The whole query is forwarded untouched, so there is no param for nuqs to type.
        const { search } = window.location
        const destination =
            queryRedirect && new URLSearchParams(search).get(queryRedirect.key) === queryRedirect.value
                ? queryRedirect.to
                : to
        // a target with its own query (a drawer to open) keeps it; the incoming query wins a clash
        const [path, own = ''] = destination.split('?')
        const query = new URLSearchParams(own)
        new URLSearchParams(search).forEach((value, key) => query.set(key, value))
        const merged = query.toString()
        router.replace(merged ? `${path}?${merged}` : path)
    }, [router, to, queryRedirect])
    // A page-level wait, so the page loader, centred — not the 16px inline spinner.
    return (
        <PageStack>
            <PageStack.Center>
                <Loading variant="mascot" />
            </PageStack.Center>
        </PageStack>
    )
}
