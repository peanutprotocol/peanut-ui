// The receipt printer's own sounds, from Aleks's receipt mock. They are made on
// the fly because the click rises in pitch as the count climbs.
export function click(ctx: AudioContext, progress: number) {
    const at = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(780 + progress * 820, at)
    osc.frequency.exponentialRampToValueAtTime(145 + progress * 170, at + 0.024)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.055, at + 0.002)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.036)
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.038)
}

export function ding(ctx: AudioContext) {
    ;[392, 523, 659].forEach((note, i) => {
        const at = ctx.currentTime + i * 0.095
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = note
        gain.gain.setValueAtTime(0.001, at)
        gain.gain.exponentialRampToValueAtTime(0.08, at + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.001, at + 0.23)
        osc.connect(gain).connect(ctx.destination)
        osc.start(at)
        osc.stop(at + 0.25)
    })
}
