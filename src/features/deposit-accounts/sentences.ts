/** Sentences of one line, one after the other: a Chinese full stop already carries its own space. */
export const sentences = (...parts: (string | false | undefined)[]): string =>
    parts.filter(Boolean).join(' ').replaceAll('。 ', '。')
