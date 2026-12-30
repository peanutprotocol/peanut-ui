'use client'

import { parseAsStringEnum, useQueryState } from 'nuqs'
import { useEffect, useState } from 'react'
import { motionStyles, selectMotion } from './motion'

const names = Object.keys(motionStyles)
const parser = parseAsStringEnum(names).withOptions({ history: 'replace' })

export function MotionPicker() {
    const [requested, setRequested] = useQueryState('motion', parser)
    const [style, setStyle] = useState('glide')
    useEffect(() => setStyle(selectMotion(requested)), [requested])
    return (
        <select
            aria-label="Motion"
            className="rounded-full border border-border-default bg-background-default px-2 py-1 text-label-l"
            value={requested ?? style}
            onChange={(event) => void setRequested(event.target.value)}
        >
            {names.map((name) => (
                <option value={name} key={name}>
                    {name[0].toUpperCase() + name.slice(1)}
                </option>
            ))}
        </select>
    )
}
