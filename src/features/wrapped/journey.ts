import type { Moment, Role, Scene, Wish, WishDesign } from './story'

export type Card = Moment | 'stamps' | 'question' | WishDesign
type Panel = 'story' | 'preview' | 'book' | 'avatar'
export interface Journey {
    scene: Scene
    panel: Panel
    playing: boolean
    role?: Role
    wish?: Wish
    card?: Card
    completed: boolean
    holding: boolean
    // The receipt page has finished printing.
    printed: boolean
}

export const initial: Journey = {
    scene: 'gift',
    panel: 'story',
    playing: false,
    completed: false,
    holding: false,
    printed: false,
}
type Event =
    | { type: 'go'; scene: Scene; play?: boolean }
    | { type: 'role'; role: Role }
    | { type: 'wish'; wish?: Wish }
    | { type: 'skip' }
    | { type: 'pause' }
    | { type: 'play' }
    | { type: 'open'; panel: 'avatar' | 'book' }
    | { type: 'preview'; card: Card }
    | { type: 'close' }
    | { type: 'caught' }
    | { type: 'hold'; value: boolean }
    | { type: 'printed' }

export function transition(state: Journey, event: Event): Journey {
    switch (event.type) {
        case 'go':
            if (event.scene === 'gift') return initial
            return {
                ...state,
                scene: event.scene,
                holding: false,
                printed: false,
                completed: event.scene === 'toss' ? false : state.completed,
                playing: event.play ?? state.playing,
                panel: 'story',
            }
        case 'wish':
            return { ...state, wish: event.wish, scene: event.wish ? 'toss' : 'hello', completed: false }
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
        case 'printed':
            return { ...state, printed: true }
        case 'hold':
            return state.scene === 'toss' ? { ...state, holding: event.value } : state
    }
}
