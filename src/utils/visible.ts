// visible draws the characters of s that a browser hides or that reorder text, so the text shown is the text the string holds:
// control characters as their picture (␛), C1 and bidirectional controls as <U+202E>. Line breaks and tabs stay. The terminal does the same.
export const visible = (s: string) => s.replace(/\r\n/g, '\n').replace(
  /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g,
  (c) => { const n = c.charCodeAt(0); return n < 0x20 ? String.fromCharCode(0x2400 + n) : n === 0x7f ? '␡' : `<U+${n.toString(16).toUpperCase().padStart(4, '0')}>` })

// markOrder shows only the characters that reorder text: a grid cell keeps the invisible ones that names and emoji are made of.
export const markOrder = (s: string) => s.replace(/[\u202a-\u202e\u2066-\u2069]/g, (c) => `<U+${c.charCodeAt(0).toString(16).toUpperCase()}>`)
