/** Local replacements for `@squirrel-labs/peanut-sdk`'s `interfaces` namespace.
 *  Lifted byte-for-byte from the SDK's `dist/index.d.ts` so consumers swap
 *  imports without behaviour change. */

export interface IPeanutLinkDetails {
    chainId: string
    tokenAmount: number | string
    tokenType?: EPeanutLinkType
    tokenAddress?: string
    tokenId?: number
    tokenDecimals?: number
    baseUrl?: string
    trackId?: string
}

export interface IPeanutUnsignedTransaction {
    from?: string
    to?: string
    data?: string
    value?: bigint
}

export enum EPeanutLinkType {
    native = 0,
    erc20 = 1,
    erc721 = 2,
    erc1155 = 3,
    inflationarytokens = 4,
}
