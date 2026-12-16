import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { loadMessages } from '../messages'

// Bridge refused the ID type for bank accounts (e.g. CN national ID or residence permit): verify again with a passport.
it('maps the reason code to its own catalog key', () => {
    expect(reasonCodeKey('bridge_id_type_unsupported')).toBe('reasons.bridge_id_type_unsupported')
})

it.each([
    ['en', "Our provider doesn't accept this ID type for bank accounts. Verify again with your passport."],
    [
        'es-419',
        'Nuestro proveedor no acepta este tipo de documento para cuentas bancarias. Vuelve a verificarte con tu pasaporte.',
    ],
    [
        'es-AR',
        'Nuestro proveedor no acepta este tipo de documento para cuentas bancarias. Volvé a verificarte con tu pasaporte.',
    ],
    [
        'pt-BR',
        'Nosso provedor não aceita este tipo de documento para contas bancárias. Verifique de novo com seu passaporte.',
    ],
    ['zh-Hans', '我们的服务商不接受将此类身份证件用于银行账户。请使用护照重新验证。'],
] as const)('has the line for %s', async (locale, copy) => {
    const messages = await loadMessages(locale)
    expect((messages.identity.reasons as Record<string, string>).bridge_id_type_unsupported).toBe(copy)
})
