/** True when text holds a null character. Databases reject or cut text at it. */
export const hasNullCharacter = text => text.includes('\u0000')
