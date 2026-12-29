// The banana receipt is one strip of paper that is too long for the page. It runs down on
// the left, comes back up on the right with the mascot on its end, and goes round again.
// Every turn is out of sight, so the route is a list of straight runs.

export const MOVES_PER_BANANA = 18
// More paper than this goes by too fast to see. The number still counts every move.
const MOST_LINES = 640
// 36 lines reach from the printer to the main button. On a tall page there are more, or
// the bananas get too wide for the page.
const LINES_DOWN = 36
const HIGHEST_LINE = 12.5
const LEFT = 0.335
const RIGHT = 0.665
export const PAPER_WIDTH = 0.28
// Later runs lie a little askew on the earlier ones: degrees, and parts of the page width.
const LEAN = [2, -2.4, -3, 3, 1, -3.6, 3.6, 1.4, -1.6, -1]
const SHIFT = [0.02, -0.02, -0.035, 0.03, 0.015, -0.015, -0.01, 0.035, 0.03, -0.035]
const HOLD = 420
// The last bit of paper stays out and becomes the card.
const KEEP = 190

/** Pixels from the top left corner of the page. */
export interface Page {
    width: number
    height: number
    /** The mascot stops between the buttons at the top and the number. */
    top: number
    number: number
    /** The paper comes out here, */
    slot: number
    /** and turns round here, behind the main button. */
    turn: number
    /** The mascot's feet, in the middle of the printer. */
    home: { x: number; y: number }
    /** The mascot's height. */
    rider: number
}
interface Point {
    x: number
    y: number
    /** Where the paper's end points: 0 is down, 180 is up. */
    angle: number
}
export interface Run extends Point {
    length: number
    /** The paper that is out when this run starts. */
    from: number
}
export interface Receipt {
    /** The height of one line. One line is one move. */
    line: number
    runs: Run[]
    length: number
    home: Page['home']
    /** The mascot waits here. */
    rest: Point
    /** The paper that is out when its end comes into view, and when it reaches the mascot. */
    scare: number
    grab: number
    time: number
    rewind: number
    slowStart: number
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const radians = (degrees: number) => (degrees * Math.PI) / 180

function along(run: Run, distance: number): Point {
    const a = radians(run.angle)
    return { x: run.x - Math.sin(a) * distance, y: run.y + Math.cos(a) * distance, angle: run.angle }
}

function route({ width, height, slot, turn, rider }: Page, line: number, length: number, longer: number) {
    const down = turn - slot
    const banana = MOVES_PER_BANANA * line
    const runs: Run[] = [{ x: LEFT * width, y: slot, angle: 0, length: down, from: 0 }]
    for (let i = 1, from = down; from < length; from += runs[i].length, i++) {
        const up = i % 2 === 1
        const first = i === 1
        const least = turn + (first ? 12 : up ? rider + 12 : rider)
        // Up to a whole number of bananas more, so that a new run's bananas cover the old ones.
        const phase = (up ? -turn : turn) - (first ? rider : 0) - least
        const more = (((phase % banana) + banana) % banana) + (i <= longer ? banana : 0)
        const angle = first ? 180 : (up ? 180 : 0) + LEAN[(i - 2) % LEAN.length]
        const x = width * ((up ? RIGHT : LEFT) + (first ? 0 : SHIFT[(i - 2) % SHIFT.length]))
        const run = { x, y: turn, angle, length: least + more, from }
        // A leaning run crosses the middle of the page in its lane.
        const before = (up ? turn - height / 2 : height / 2) + rider
        runs.push(first ? run : { ...run, ...along({ ...run, y: height / 2 }, -before) })
    }
    return runs
}

// A sheet is two bananas longer than its run. When it fills the run it jumps back by two
// bananas, which look the same, so a short sheet prints any number of moves.
const loop = (line: number) => 2 * MOVES_PER_BANANA * line
export const sheetLength = (run: Run, line: number) => run.length + loop(line)
/** How far the sheet has come along its run, or null while it is out of sight. */
export function sheetAt({ runs, line }: Pick<Receipt, 'runs' | 'line'>, index: number, out: number) {
    const run = runs[index]
    const far = out - run.from
    const buried = index > 0 && index <= endOf({ runs }, out).index - 6
    if (far <= 0 || buried) return null
    return far <= sheetLength(run, line) ? far : run.length + ((far - run.length) % loop(line))
}

export function endOf({ runs }: Pick<Receipt, 'runs'>, out: number) {
    let index = 0
    while (index + 1 < runs.length && out > runs[index + 1].from) index++
    return { index, ...along(runs[index], out - runs[index].from) }
}

export function planReceipt(moves: number, page: Page): Receipt {
    const { width, slot, turn, home, rider, top, number } = page
    const lines = Math.min(moves, MOST_LINES)
    const usual = Math.min((turn - slot) / LINES_DOWN, HIGHEST_LINE)
    const grab = turn - slot + turn - home.y
    let best = { cost: Infinity, line: 0, runs: [] as Run[] }
    // Lines a little higher or lower, or a longer first turn, move the place where the paper stops.
    // Take the smallest change that leaves the mascot in full view, if possible not upside down.
    for (let change = -0.36; change < 0.36; change += 0.01) {
        for (let longer = 0; longer < 3; longer++) {
            const line = usual * (1 + change)
            const length = lines * line
            const runs = route(page, line, length, longer)
            const { index, y } = endOf({ runs }, length)
            const up = index % 2 === 1
            if (longer && longer >= index) continue
            const seen =
                length < grab - 20 ||
                (up
                    ? y > top + rider + 4 && y < (index === 1 ? home.y - 14 : number - 24)
                    : index > 0 && y > top + 12 && y < number - rider)
            const cost = Math.abs(change) + longer * 0.05 + (index && !up ? 0.15 : 0) + (seen ? 0 : 10)
            if (cost < best.cost) best = { cost, line, runs }
        }
    }
    const length = lines * best.line
    return {
        line: best.line,
        runs: best.runs,
        length,
        home,
        rest: { x: RIGHT * width, y: home.y, angle: 180 },
        scare: length > grab ? turn - slot + 3 * best.line : Infinity,
        grab,
        time: Math.min(7300, 3400 + 1120 * Math.log10(moves)),
        rewind: clamp(150 + length * 0.22, 0, 900),
        slowStart: clamp(0.3 + (0.2 * Math.log(moves / 216)) / Math.log(3), 0.3, 0.5),
    }
}

// Slow first lines, a fast middle, slow last lines. A longer receipt starts slower for
// longer, so that the first turn is easy to follow.
function ease(x: number, start: number) {
    const stop = 0.45
    const speed = 1 / (1 - (2 * start) / 3 - (2 * stop) / 3)
    if (x < start) return (speed * x ** 3) / (3 * start * start)
    if (x < 1 - stop) return speed * (x - (2 * start) / 3)
    return 1 - (speed * (1 - x) ** 3) / (3 * stop * stop)
}

/** The part of the moves that is printed and the paper that is out, some milliseconds after the start. */
export function receiptAt({ length, time, rewind, slowStart }: Receipt, elapsed: number) {
    const share = ease(clamp(elapsed / time), slowStart)
    if (elapsed < time) return { phase: 'printing' as const, share, out: share * length }
    const back = clamp((elapsed - time - HOLD) / rewind)
    return {
        phase: back === 0 ? ('holding' as const) : back < 1 ? ('rewinding' as const) : ('done' as const),
        share: 1,
        out: length + (Math.min(length, KEEP) - length) * back ** 2.4,
    }
}

/** How the paper has carried the mascot away from the middle of the printer. */
export function rideAt(receipt: Receipt, out: number) {
    const { home, rest, grab } = receipt
    const { x, y, angle } = out > grab ? endOf(receipt, out) : rest
    return { x: x - home.x, y: y - home.y, tilt: angle - 180 }
}

export const poses = ['pointing-down', 'worried', 'cheering', 'too-cool'] as const
export type Pose = (typeof poses)[number]

/** Scared for the first turn only. After that the mascot enjoys the ride. */
export function poseAt(receipt: Receipt, { phase, out }: ReturnType<typeof receiptAt>): Pose {
    const { index } = endOf(receipt, out)
    if (phase === 'rewinding' || phase === 'done') return 'cheering'
    if (out <= receipt.scare) return 'pointing-down'
    if (index === 1) return phase === 'printing' ? 'worried' : 'cheering'
    return index % 2 ? 'too-cool' : 'cheering'
}
