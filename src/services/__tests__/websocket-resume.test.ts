import { PeanutWebSocket } from '@/services/websocket'

it('reopens a dropped transport on return without duplicating a connection or undoing sign-out', () => {
    const original = global.WebSocket
    const transport = {
        readyState: 0,
        close: jest.fn(),
        onclose: null as null | ((event: Partial<CloseEvent>) => void),
    }
    const open = jest.fn(() => ({ ...transport }))
    global.WebSocket = Object.assign(open, { CONNECTING: 0, OPEN: 1, CLOSED: 3 }) as unknown as typeof WebSocket
    const socket = new PeanutWebSocket('https://api.peanut.test', '/ws')
    try {
        socket.connect()
        socket.resume()
        expect(open).toHaveBeenCalledTimes(1)
        const first = open.mock.results[0].value
        first.readyState = 3
        first.onclose({ code: 1000, wasClean: true })
        socket.resume()
        expect(open).toHaveBeenCalledTimes(2)
        const second = open.mock.results[1].value
        second.readyState = 3
        second.onclose({ code: 4401, wasClean: false })
        socket.resume()
        expect(open).toHaveBeenCalledTimes(2)
        socket.disconnect()
        socket.resume()
        expect(open).toHaveBeenCalledTimes(2)
    } finally {
        socket.disconnect()
        global.WebSocket = original
    }
})
