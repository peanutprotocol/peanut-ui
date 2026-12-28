import { useState, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Decal } from './Artwork'
import { roles, sticker, type Role } from './story'
import styles from './wrapped.module.css'

export function Roles({ choose }: { choose: (role: Role) => void }) {
    const t = useTranslations('wrapped')
    const [offset, setOffset] = useState(0)
    return (
        <>
            <h2>{t('role')}</h2>
            <div className={styles.roles}>
                {roles.slice(offset, offset + 3).map((role) => (
                    <button key={role} onClick={() => choose(role)}>
                        <Decal src={sticker(role)} />
                        <span>
                            <b>{t(`title.${role}`)}</b>
                            {t(`line.${role}`)}
                        </span>
                    </button>
                ))}
            </div>
            <Button variant="secondary" icon="dice" onClick={() => setOffset(offset ? 0 : 3)}>
                {t('roll')}
            </Button>
        </>
    )
}

export function Awards({
    trophyRef,
    question,
    setQuestion,
    show,
}: {
    trophyRef: Ref<HTMLButtonElement>
    question: Role
    setQuestion: (role: Role) => void
    show: (role: Role) => void
}) {
    const t = useTranslations('wrapped')
    return (
        <>
            <h2>{t('awards')}</h2>
            <Decal src={sticker(question)} className={styles.inlineArt} />
            <p>{t(`question.${question}`)}</p>
            <div className={styles.tools}>
                <Button
                    shape="square"
                    variant="secondary"
                    icon="dice"
                    aria-label={t('another')}
                    onClick={() => setQuestion(roles[(roles.indexOf(question) + 1) % roles.length])}
                />
                <Button ref={trophyRef} variant="secondary" onClick={() => show(question)}>
                    {t('trophy')}
                </Button>
            </div>
        </>
    )
}
