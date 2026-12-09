/**
 * Incrementally extracts the decoded `"replyText"` value from a partially streamed JSON object.
 * Returns `undefined` until `"replyText": "` has started, and stops cleanly before incomplete escapes.
 */
export function extractStreamingReplyText(partialJson: string): string | undefined {
  const keyMatch = /"replyText"\s*:\s*"/.exec(partialJson)
  if (!keyMatch) return undefined

  let i = keyMatch.index + keyMatch[0].length
  let out = ''

  while (i < partialJson.length) {
    const ch = partialJson[i]!
    if (ch === '"') {
      return out
    }
    if (ch === '\\') {
      if (i + 1 >= partialJson.length) break
      const next = partialJson[i + 1]!
      if (next === '"') {
        out += '"'
        i += 2
      } else if (next === '\\') {
        out += '\\'
        i += 2
      } else if (next === '/') {
        out += '/'
        i += 2
      } else if (next === 'b') {
        out += '\b'
        i += 2
      } else if (next === 'f') {
        out += '\f'
        i += 2
      } else if (next === 'n') {
        out += '\n'
        i += 2
      } else if (next === 'r') {
        out += '\r'
        i += 2
      } else if (next === 't') {
        out += '\t'
        i += 2
      } else if (next === 'u') {
        if (i + 5 >= partialJson.length) break
        const hex = partialJson.slice(i + 2, i + 6)
        const code = Number.parseInt(hex, 16)
        if (!Number.isNaN(code)) {
          // Hold lone high surrogate if the trailing low surrogate escape has only partially arrived.
          if (code >= 0xd800 && code <= 0xdbff) {
            const rest = partialJson.slice(i + 6)
            if (rest.length === 0 || (rest.startsWith('\\') && rest.length < 6)) {
              break
            }
          }
          out += String.fromCharCode(code)
          i += 6
        } else {
          out += 'u'
          i += 2
        }
      } else {
        out += next
        i += 2
      }
      continue
    }
    out += ch
    i += 1
  }

  return out
}
