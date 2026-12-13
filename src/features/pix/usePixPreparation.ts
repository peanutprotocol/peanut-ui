'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { hashKey, useQueryClient, type QueryKey } from '@tanstack/react-query'
import type { Address } from 'viem'
import { PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import type { PreparedUserOp } from '@/hooks/wallet/preparedUserOp'
import { usePreparedSpend } from '@/hooks/wallet/usePreparedSpend'
import type { PixPrepared } from '@/services/pix'
import { areEvmAddressesEqual } from '@/utils/general.utils'
import { rhinoDepositWithIdCalls } from '@/utils/rhino-deposit.utils'
import { quoteMovedAgainstUser, signMatchesDisplay } from './pixFlow.utils'

/** Per request (one code or key and amount): the first preparation and two refreshes. */
const MAX_PREPARATIONS = 3

/** A review answer of either Pix flow: its figures, and the preparation the API made, if it made one. */
type Review = { withdrawUsd: string; amountBrl: string; prepared?: PixPrepared }

/** What one tap may use: the review's commitment, and the wallet's op for it when the op was ready. */
export interface TakenPreparation {
    token: string
    sign: PixPrepared['sign']
    op: PreparedUserOp | null
}

/** A preparation the review can stand on: the wallet's own USDC, for exactly the USD the review shows. */
function usablePreparation(review: Review | null): PixPrepared | null {
    const prepared = review?.prepared
    if (!review || !prepared) return null
    const { sign } = prepared
    const onContract =
        sign.kind === 'deposit-with-id' &&
        areEvmAddressesEqual(sign.tokenAddress, PEANUT_WALLET_TOKEN) &&
        signMatchesDisplay(review, sign)
    return onContract ? prepared : null
}

/**
 * The review's preparation for the tap (TASK-25863). While the review is on screen, the wallet prepares the
 * deposit's op for the commitment the review prepared. A tap may start a signature on it for `signWithinMs`
 * after its answer arrived, on this device's clock. When that passes on an open review, the review is read
 * again, while its request has had fewer than three preparations; after that the review keeps its figures
 * and the tap follows today's order. A new request (another amount) starts again at zero; the API's budget
 * bounds them. A tap takes the preparation once: the screen prepares nothing after it. A refresh that
 * fails keeps the review as it was and stops the screen's preparations too.
 */
export function usePixPreparation<R extends Review>({
    review,
    arrivedAt,
    idle,
    request,
    read,
}: {
    /** The review answer on screen, or null. */
    review: R | null
    /** When that answer arrived, on this device's clock: the query's `dataUpdatedAt`. */
    arrivedAt: number
    /** The review is on screen and no attempt is in flight. */
    idle: boolean
    /** The key of the review's query: a refresh's answer replaces its data. */
    request: QueryKey
    /** Reads the review once, as the query's own read does. */
    read: () => Promise<R>
}) {
    const { prepare, isCurrent } = usePreparedSpend()
    const queryClient = useQueryClient()
    // the read of the latest render: a new function each render is no reason to restart the timer
    const reader = useRef({ request, read })
    useEffect(() => {
        reader.current = { request, read }
    })
    // the request whose preparations are counted, and how many it had
    const counted = useRef({ request: '', seen: 0 })
    const stopped = useRef(false)
    const op = useRef<{ token: string; handle: PreparedUserOp | null } | null>(null)
    const [refreshing, setRefreshing] = useState(false)
    const [movedFor, setMovedFor] = useState<number | null>(null)
    const prepared = usablePreparation(review)
    const requestHash = hashKey(request)
    // the token of the preparation held for the review on screen, until its request may not refresh it
    const held = useRef<string | null>(null)
    useEffect(() => {
        held.current = prepared?.token ?? null
    }, [prepared])

    // a new preparation: count it, and prepare the wallet's op for exactly the calls the deposit sends
    useEffect(() => {
        if (!prepared || stopped.current || op.current?.token === prepared.token) return
        if (counted.current.request !== requestHash) counted.current = { request: requestHash, seen: 0 }
        counted.current.seen += 1
        const current: { token: string; handle: PreparedUserOp | null } = { token: prepared.token, handle: null }
        op.current = current
        const amount = BigInt(prepared.sign.payAmountUnits)
        const calls = rhinoDepositWithIdCalls({
            tokenAddress: prepared.sign.tokenAddress as Address,
            contractAddress: prepared.sign.contractAddress as Address,
            amount,
            commitmentId: prepared.sign.commitmentId,
        })
        void prepare(calls, { requiredUsdcAmount: amount }).then((handle) => {
            current.handle = handle
        })
    }, [prepared, prepare, requestHash])

    // aged out on an open review: read it again while its request may ask more
    useEffect(() => {
        if (!prepared || !idle || stopped.current) return
        const timer = setTimeout(
            () => {
                if (counted.current.seen >= MAX_PREPARATIONS) {
                    held.current = null
                    return
                }
                setRefreshing(true)
                const { request: key, read: readReview } = reader.current
                // Read beside the query, never through it: a failed refetch would set the query's error
                // next to its data, and the screen would show a refusal over a review that was payable.
                void readReview()
                    .then((next) => {
                        const updatedAt = Date.now()
                        queryClient.setQueryData(key, next, { updatedAt })
                        if (review && quoteMovedAgainstUser(review, next)) setMovedFor(updatedAt)
                    })
                    .catch(() => {
                        stopped.current = true
                    })
                    .finally(() => setRefreshing(false))
            },
            Math.max(0, arrivedAt + prepared.signWithinMs - Date.now())
        )
        return () => clearTimeout(timer)
    }, [prepared, arrivedAt, idle, review, queryClient])

    /** Whether the next read of the review for `asked` (its query's key) asks the API to prepare. */
    const shouldPrepare = useCallback(
        (asked: QueryKey) =>
            !stopped.current && (counted.current.request !== hashKey(asked) || counted.current.seen < MAX_PREPARATIONS),
        []
    )

    /**
     * Whether a preparation is held for the review on screen. Its queries then read nothing on focus or
     * reconnect: each read asks the API to prepare again, and this hook refreshes the review itself.
     */
    const holds = useCallback(() => !stopped.current && held.current !== null, [])

    /** At the tap: the preparation of the review on screen while it may still be signed, or null. */
    const take = useCallback(
        (shown: Review | null): TakenPreparation | null => {
            setMovedFor(null)
            if (stopped.current || !prepared || shown?.prepared?.token !== prepared.token) return null
            const age = Date.now() - arrivedAt
            // a clock that went back proves no age
            if (!(age >= 0 && age < prepared.signWithinMs)) return null
            stopped.current = true
            const handle = op.current?.token === prepared.token ? op.current.handle : null
            return { token: prepared.token, sign: prepared.sign, op: handle && isCurrent(handle) ? handle : null }
        },
        [prepared, arrivedAt, isCurrent]
    )

    return {
        shouldPrepare,
        holds,
        take,
        /** The review is read again because its preparation aged out: the tap waits for it. */
        refreshing,
        /** The figures that refresh brought moved against the user. */
        movedAgainstUser: movedFor !== null && movedFor === arrivedAt,
    }
}
