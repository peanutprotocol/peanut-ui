import { endOf, planReceipt, poseAt, receiptAt, rideAt, MOVES_PER_BANANA, type Page } from '../receiptRoute'

// Measured in the app on phones from 320x480 to 430x932: width, height, slot, turn, home x and y, rider.
const pages = [
    [286, 458, 190, 418, 145, 187, 66],
    [286, 518, 201, 478, 146, 199, 78],
    [326, 590, 216, 550, 166, 213, 88],
    [341, 617, 221, 577, 173, 218, 92],
    [356, 650, 226, 610, 181, 224, 96],
    [356, 713, 226, 673, 181, 224, 96],
    [356, 794, 226, 754, 181, 224, 96],
    [396, 840, 231, 800, 201, 228, 96],
].map(
    ([width, height, slot, turn, x, y, rider]): Page => ({
        width,
        height,
        top: 81,
        number: height * 0.62,
        slot,
        turn,
        home: { x, y },
        rider,
    })
)
const totals = Array.from({ length: 623 }, (_, i) => i + 18)

it('stops every receipt with the mascot in full view, or before the paper reaches him', () => {
    for (const page of pages)
        for (const moves of totals) {
            const receipt = planReceipt(moves, page)
            const { x, y, angle } = endOf(receipt, receipt.length)
            const standing = angle > 90
            const waits = receipt.length < receipt.grab
            const inView = standing
                ? y - page.rider > page.top && y < page.number
                : y > page.top && y + page.rider <= page.number
            if (!waits && !(inView && x > 0 && x < page.width))
                throw new Error(`${moves} moves on a page of ${page.height} px stop at ${x}, ${y}`)
        }
})

it('hides every turn of the paper', () => {
    for (const page of pages) {
        const { runs } = planReceipt(640, page)
        for (const run of runs.slice(0, -1)) {
            const { y, angle } = endOf({ runs: [run] }, run.from + run.length)
            if (angle > 90) expect(y).toBeLessThan(0)
            else expect(y).toBeGreaterThanOrEqual(page.turn - 2)
        }
    }
})

it('lays the bananas of a new run on the old ones', () => {
    for (const page of pages) {
        const { runs, line } = planReceipt(640, page)
        const place = ({ y, from, angle }: (typeof runs)[number]) => (angle > 90 ? y + from : y - from)
        runs.slice(3).forEach((run, i) => {
            const bananas = (place(run) - place(runs[i + 1])) / (MOVES_PER_BANANA * line)
            expect(Math.abs(bananas - Math.round(bananas))).toBeLessThan(0.02)
        })
    }
})

it('counts every move, although the paper itself gets no longer than 640 lines', () => {
    const receipt = planReceipt(1_000_000, pages[4])
    expect(receipt.length / receipt.line).toBeCloseTo(640)
    expect(receiptAt(receipt, receipt.time)).toMatchObject({ phase: 'holding', share: 1, out: receipt.length })
})

it('prints forwards, pulls the paper back and then hands over the card', () => {
    const receipt = planReceipt(216, pages[4])
    const outs = Array.from({ length: 60 }, (_, i) => receiptAt(receipt, (receipt.time * i) / 59).out)
    expect(outs[0]).toBe(0)
    expect(outs).toEqual([...outs].sort((a, b) => a - b))
    expect(receiptAt(receipt, receipt.time + 420 + receipt.rewind / 2)).toMatchObject({ phase: 'rewinding' })
    const end = receiptAt(receipt, receipt.time + 420 + receipt.rewind + 1)
    expect(end.phase).toBe('done')
    expect(rideAt(receipt, end.out)).toMatchObject({ y: 0, tilt: 0 })
})

it('scares the mascot for the first turn only and never at the end', () => {
    for (const moves of totals) {
        const receipt = planReceipt(moves, pages[4])
        expect(poseAt(receipt, receiptAt(receipt, 0))).toBe('pointing-down')
        for (const wait of [0, 420 + receipt.rewind / 2, 1400])
            expect(poseAt(receipt, receiptAt(receipt, receipt.time + wait))).not.toBe('worried')
    }
    const long = planReceipt(640, pages[4])
    const second = { phase: 'printing' as const, share: 0.5, out: long.runs[2].from + 1 }
    expect(poseAt(long, { ...second, out: long.grab + 1 })).toBe('worried')
    expect(poseAt(long, second)).toBe('cheering')
})
