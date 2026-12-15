'use client'

import { createContext, useContext } from 'react'
import { QueryClientContext, type QueryClient } from '@tanstack/react-query'

const FALLBACK_QUERY_CLIENT_CONTEXT = createContext<QueryClient | undefined>(undefined)

// safe wrapper for hooks/components rendered in tests that mock @tanstack/react-query without QueryClientContext
export function useOptionalQueryClient(): QueryClient | undefined {
    return useContext(QueryClientContext ?? FALLBACK_QUERY_CLIENT_CONTEXT)
}
