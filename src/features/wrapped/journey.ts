import type { Moment, Role, Scene } from './story'

export type Card = Moment | 'stamps' | 'question'
type Panel = 'story' | 'preview' | 'book' | 'avatar'
export interface Journey {
    scene: Scene
    panel: Panel
    playing: boolean
    role?: Role
    card?: Card
    completed: boolean
    holding: boolean
}

export const initial: Journey = { scene: 'gift', panel: 'story', playing: false, completed: false, holding: false }
type Event =
    | { type: 'go'; scene: Scene; play?: boolean }
    | { type: 'role'; role: Role }
    | { type: 'skip' }
    | { type: 'pause' }
    | { type: 'play' }
    | { type: 'open'; panel: 'avatar' | 'book' }
    | { type: 'preview'; card: Card }
    | { type: 'close' }
    | { type: 'caught' }
    | { type: 'hold'; value: boolean }

export function transition(state: Journey, event: Event): Journey {
    switch (event.type) {
        case 'go':
            if (event.scene === 'gift') return initial
            return {
                ...state,
                scene: event.scene,
                holding: false,
                playing: event.play ?? state.playing,
                panel: 'story',
            }
        case 'role':
            return { ...state, role: event.role, scene: event.role }
        case 'skip':
            return { ...state, role: undefined, scene: 'album' }
        case 'pause':
            return { ...state, playing: false }
        case 'play':
            return { ...state, playing: true }
        case 'open':
            return { ...state, panel: event.panel, holding: false }
        case 'preview':
            return { ...state, panel: 'preview', card: event.card, holding: false }
        case 'close':
            return { ...state, panel: 'story', card: undefined }
        case 'caught':
            return { ...state, completed: true }
        case 'hold':
            return state.scene === 'toss' ? { ...state, holding: event.value } : state
    }
}
