import { useState, useEffect, useCallback } from 'react'
import { useDebounce } from './useDebounce'
import { useQuery } from '@tanstack/react-query'
import { fetchDisplayRate, FxApiError, type FxRateSide } from '@/utils/fx.utils'
import { checkedConversion, parsePositiveRate } from '@/lib/money'

type InputValue = number | ''

interface UseExchangeRateProps {
    sourceCurrency: string
    destinationCurrency: string
    initialSourceAmount?: number
    enabled?: boolean
    /** The side the flow behind the screen pays; `buy` for a deposit into `destinationCurrency`. */
    side?: FxRateSide
}

interface UseExchangeRateReturn {
    sourceAmount: InputValue
    destinationAmount: InputValue
    destinationInputValue: string
    exchangeRate: number
    isLoading: boolean
    isError: boolean
    handleSourceAmountChange: (amount: InputValue) => void
    handleDestinationAmountChange: (inputValue: string, amount: InputValue) => void
    getDestinationDisplayValue: () => string
}

export function useExchangeRate({
    sourceCurrency,
    destinationCurrency,
    initialSourceAmount = 10,
    enabled = true,
    side = 'sell',
}: UseExchangeRateProps): UseExchangeRateReturn {
    // State
    const [sourceAmount, setSourceAmount] = useState<InputValue>(
        Number.isFinite(initialSourceAmount) ? initialSourceAmount : ''
    )
    const [destinationAmount, setDestinationAmount] = useState<InputValue>('')
    const [destinationInputValue, setDestinationInputValue] = useState('')
    const [lastEditedField, setLastEditedField] = useState<'source' | 'destination' | null>(null)

    // Debounced values
    const debouncedSourceAmount = useDebounce(sourceAmount, 500)
    const debouncedDestinationAmount = useDebounce(destinationAmount, 500)

    // Utility functions
    const isValidAmount = (amount: InputValue): amount is number =>
        typeof amount === 'number' && Number.isFinite(amount) && amount > 0

    const clearDestinationFields = () => {
        setDestinationAmount('')
        setDestinationInputValue('')
    }

    const updateDestinationFromCalculation = (calculatedAmount: number) => {
        if (!Number.isFinite(calculatedAmount)) {
            clearDestinationFields()
            return
        }
        setDestinationAmount(calculatedAmount)
        setDestinationInputValue(calculatedAmount.toFixed(2))
    }

    // Handlers
    const handleSourceAmountChange = useCallback((amount: InputValue) => {
        setSourceAmount(typeof amount === 'number' && !Number.isFinite(amount) ? '' : amount)
        setLastEditedField('source')
    }, [])

    const handleDestinationAmountChange = useCallback((inputValue: string, amount: InputValue) => {
        const valid = amount === '' || Number.isFinite(amount)
        setDestinationInputValue(valid ? inputValue : '')
        setDestinationAmount(valid ? amount : '')
        setLastEditedField('destination')
    }, [])

    const getDestinationDisplayValue = useCallback(() => {
        if (lastEditedField === 'destination') {
            return destinationInputValue
        }

        if (destinationAmount === '') {
            return ''
        }

        return typeof destinationAmount === 'number' ? destinationAmount.toFixed(2) : String(destinationAmount)
    }, [lastEditedField, destinationInputValue, destinationAmount])

    // Client-side cached exchange rate (5 minutes)
    const {
        data: rateData,
        // v5 isLoading = pending && fetching — pair changes still show the
        // skeleton, background refetches don't flash it over live data
        isLoading,
        isError,
    } = useQuery<{ rate: number }>({
        queryKey: ['exchangeRate', sourceCurrency, destinationCurrency, side],
        // First-party browsers and native clients both call api.peanut.me
        // directly. This preserves the real client IP at the API rate limiter;
        // proxying normal web traffic through Vercel collapses every user onto
        // one egress address and lets one noisy client throttle everyone.
        queryFn: async () => ({ rate: await fetchDisplayRate(sourceCurrency, destinationCurrency, side) }),
        staleTime: 5 * 60 * 1000, // 5 minutes
        gcTime: 10 * 60 * 1000, // garbage collect after 10 minutes
        refetchOnWindowFocus: true, // Refresh rates when user returns to tab
        refetchInterval: 5 * 60 * 1000, // Auto-refresh every 5 minutes
        // Invalid or unsupported pairs are deterministic client outcomes. Do
        // not turn one selection into four identical rate-limited requests.
        retry: (failureCount, error) =>
            !(error instanceof FxApiError && [400, 404, 429].includes(error.status)) && failureCount < 3,
        enabled: enabled && !!sourceCurrency && !!destinationCurrency,
    })

    // TanStack intentionally retains the last successful data when a
    // background refetch fails. FX must fail closed instead: otherwise a
    // repeatedly failing refresh can leave an arbitrarily old conversion on
    // screen even though the query is in its terminal error state.
    const exchangeRate = isError || !rateData ? 0 : (parsePositiveRate(rateData.rate) ?? 0)

    // Recalculate amounts when debounced inputs or rate changes (no extra loading toggles)
    useEffect(() => {
        if (exchangeRate <= 0) {
            if (lastEditedField === 'destination') setSourceAmount('')
            else clearDestinationFields()
            return
        }

        const hasValidSource = isValidAmount(debouncedSourceAmount)
        const hasValidDestination = isValidAmount(debouncedDestinationAmount)

        if (lastEditedField === 'source') {
            if (!hasValidSource) {
                clearDestinationFields()
                return
            }
            const calculatedAmount = checkedConversion(debouncedSourceAmount, exchangeRate, 1)
            if (calculatedAmount === null) clearDestinationFields()
            else updateDestinationFromCalculation(calculatedAmount)
            return
        }

        if (lastEditedField === 'destination') {
            if (!hasValidDestination) {
                setSourceAmount('')
                return
            }
            const calculatedSourceAmount = checkedConversion(debouncedDestinationAmount, 1, exchangeRate)
            setSourceAmount(calculatedSourceAmount === null ? '' : Number(calculatedSourceAmount.toFixed(2)))
            return
        }

        // Initial load - calculate destination from source
        if (!lastEditedField && hasValidSource) {
            const calculatedAmount = checkedConversion(debouncedSourceAmount, exchangeRate, 1)
            if (calculatedAmount === null) clearDestinationFields()
            else updateDestinationFromCalculation(calculatedAmount)
        }
    }, [debouncedSourceAmount, debouncedDestinationAmount, lastEditedField, exchangeRate])

    // Update source amount when initial amount changes
    useEffect(() => {
        setSourceAmount(Number.isFinite(initialSourceAmount) ? initialSourceAmount : '')
    }, [initialSourceAmount])

    return {
        sourceAmount,
        destinationAmount,
        destinationInputValue,
        exchangeRate,
        isLoading,
        isError,
        handleSourceAmountChange,
        handleDestinationAmountChange,
        getDestinationDisplayValue,
    }
}
