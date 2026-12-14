const EXTRA = [
  'arent', 'youre', 'theyre', 'wouldnt', 'couldnt', 'shouldnt', 'wasnt', 'werent',
  'havent', 'hasnt', 'hadnt', 'youll', 'theyll', 'shes', 'weve', 'theyve', 'youve', 'ok'
]

let loading

export function loadDictionary() {
  if (!loading) {
    loading = import('./en-words.txt?raw').then((mod) => {
      const rank = new Map()
      let index = 0
      for (const line of String(mod.default).split(/\s+/)) {
        const word = line.trim().toLowerCase()
        if (word && !rank.has(word)) rank.set(word, index++)
      }
      for (const word of EXTRA) if (!rank.has(word)) rank.set(word, rank.size)
      return rank
    })
  }
  return loading
}

export function nameSet(names) {
  const set = new Set()
  for (const name of names || []) {
    for (const part of String(name).toLowerCase().split(/[^a-z']+/)) {
      if (part) set.add(part.replace(/'/g, ''))
    }
  }
  return set
}

function plain(word) {
  return word.toLowerCase().replace(/[’']/g, '')
}

function stems(word) {
  const found = []
  if (word.endsWith('ies') && word.length > 4) found.push(word.slice(0, -3) + 'y')
  if (word.endsWith('ing') && word.length > 5) {
    const stem = word.slice(0, -3)
    found.push(stem, `${stem}e`)
    if (stem.length > 3 && stem.at(-1) === stem.at(-2)) found.push(stem.slice(0, -1))
  }
  if (word.endsWith('ed') && word.length > 4) {
    const stem = word.slice(0, -2)
    found.push(stem, word.slice(0, -1))
    if (stem.length > 3 && stem.at(-1) === stem.at(-2)) found.push(stem.slice(0, -1))
  }
  if (word.endsWith('es') && word.length > 4) found.push(word.slice(0, -2))
  if (word.endsWith('ly') && word.length > 4) found.push(word.slice(0, -2))
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) found.push(word.slice(0, -1))
  return found
}

function known(word, dict, names) {
  const base = plain(word)
  if (base.length < 2) return true
  if (names?.has(base) || dict.has(base)) return true
  return stems(base).some((stem) => dict.has(stem) || names?.has(stem))
}

function looksLikeName(text, start, word) {
  if (word.length < 2) return false
  if (word !== word[0].toUpperCase() + word.slice(1).toLowerCase()) return false
  const before = text.slice(0, start)
  return before.trim() !== '' && !/[.!?]["')\]]*\s*$/.test(before)
}

function insideLink(text, start) {
  return /https?:\/\/\S*$/.test(text.slice(0, start))
}

function stillTyping(text, start, word, focused) {
  if (!focused) return false
  const end = start + word.length
  if (end < text.length && /[^A-Za-z'’]/.test(text[end])) return false
  return true
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'

function edits(word) {
  const out = []
  for (let i = 0; i <= word.length; i += 1) {
    const left = word.slice(0, i)
    const right = word.slice(i)
    if (right) out.push(left + right.slice(1))
    if (right.length > 1) out.push(left + right[1] + right[0] + right.slice(2))
    for (const letter of LETTERS) {
      out.push(left + letter + right)
      if (right) out.push(left + letter + right.slice(1))
    }
  }
  return out
}

function matchCase(original, suggestion) {
  if (original === original.toUpperCase()) return suggestion.toUpperCase()
  if (original[0] !== original[0].toLowerCase()) return suggestion[0].toUpperCase() + suggestion.slice(1)
  return suggestion
}

export function suggest(word, dict) {
  const base = plain(word)
  const found = []
  const seen = new Set()
  for (const candidate of edits(base)) {
    if (!dict.has(candidate) || seen.has(candidate)) continue
    seen.add(candidate)
    found.push(candidate)
  }
  found.sort((a, b) => dict.get(a) - dict.get(b))
  return found.slice(0, 4).map((item) => matchCase(word, item))
}

export function spellIssues(text, dict, names, focused) {
  if (!dict || !text) return []
  const issues = []
  const pattern = /[A-Za-z]+(?:['’][A-Za-z]+)?/g
  for (const match of text.matchAll(pattern)) {
    const word = match[0]
    const start = match.index
    if (insideLink(text, start) || looksLikeName(text, start, word)) continue
    if (stillTyping(text, start, word, focused)) continue
    if (known(word, dict, names)) continue
    issues.push({ start, end: start + word.length, word, suggestions: suggest(word, dict) })
  }
  return issues
}

export function applySuggestion(text, issue, suggestion) {
  return text.slice(0, issue.start) + suggestion + text.slice(issue.end)
}
