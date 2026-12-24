import { initial, transition } from '../journey'

it('resumes the same scene after returning from a private preview', () => {
    const story = transition(initial, { type: 'go', scene: 'dual', play: true })
    const preview = transition(story, { type: 'preview', card: 'dual' })
    expect(preview.panel).toBe('preview')
    expect(transition(preview, { type: 'close' })).toEqual(story)
    expect(transition(transition(preview, { type: 'pause' }), { type: 'close' }).playing).toBe(false)
})
it('drops a drag when leaving Toss and clears the award on replay', () => {
    const game = transition(initial, { type: 'go', scene: 'toss' })
    const held = transition(game, { type: 'hold', value: true })
    const final = transition(transition(held, { type: 'caught' }), { type: 'go', scene: 'final' })
    expect(final.holding).toBe(false)
    expect(final.completed).toBe(true)
    expect(transition(final, { type: 'go', scene: 'gift' })).toEqual(initial)
})
it('can change or skip a self-selected role', () => {
    const picked = transition(initial, { type: 'role', role: 'planner' })
    const skipped = transition(picked, { type: 'skip' })
    expect(skipped.role).toBeUndefined()
    expect(skipped.scene).toBe('album')
})

it('does not carry an old wish into a skip, change or replay', () => {
    const tacos = transition(initial, { type: 'wish', wish: 'tacos' })
    expect(tacos.scene).toBe('toss')
    const caught = transition(tacos, { type: 'caught' })
    const back = transition(caught, { type: 'go', scene: 'wish' })
    const changed = transition(back, { type: 'wish', wish: 'coffee' })
    expect(changed).toMatchObject({ scene: 'toss', wish: 'coffee', completed: false })
    const skipped = transition(back, { type: 'wish' })
    expect(skipped.wish).toBeUndefined()
    expect(skipped.scene).toBe('hello')
    expect(transition(caught, { type: 'go', scene: 'gift' })).toEqual(initial)
})
