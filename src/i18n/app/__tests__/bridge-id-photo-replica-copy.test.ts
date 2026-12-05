import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { loadMessages } from '../messages'

// Bridge took the ID photo for a picture of a screen or a copy (no "final" wording): the user takes a new photo.
it('maps the reason code to its own catalog key', () => {
    expect(reasonCodeKey('bridge_id_photo_replica')).toBe('reasons.bridge_id_photo_replica')
})

it.each([
    ['en', 'Your ID photo looked like a picture of a screen or a copy. Take a new photo of your physical ID.'],
    [
        'es-419',
        'La foto de tu documento parecía una foto de una pantalla o una copia. Toma una foto nueva de tu documento físico.',
    ],
    [
        'es-AR',
        'La foto de tu documento parecía una foto de una pantalla o una copia. Sacá una foto nueva de tu documento físico.',
    ],
    [
        'pt-BR',
        'A foto do seu documento parecia uma foto de uma tela ou uma cópia. Tire uma nova foto do seu documento físico.',
    ],
] as const)('has the line for %s', async (locale, copy) => {
    const messages = await loadMessages(locale)
    expect((messages.identity.reasons as Record<string, string>).bridge_id_photo_replica).toBe(copy)
})
