import { forwardRef, useEffect, useMemo, useRef, useState } from 'react'
import { applySuggestion, loadDictionary, nameSet, spellIssues } from './spell.js'

const SpellArea = forwardRef(function SpellArea({
  id,
  value,
  onChange,
  placeholder,
  rows = 3,
  maxLength,
  ariaLabel,
  names,
  onPaste
}, ref) {
  const areaRef = useRef(null)
  const backRef = useRef(null)
  const [dict, setDict] = useState(null)
  const [focused, setFocused] = useState(false)
  const [caret, setCaret] = useState(0)
  const knownNames = useMemo(() => nameSet(names), [names])

  useEffect(() => {
    let cancel = false
    loadDictionary().then((rank) => { if (!cancel) setDict(rank) }).catch(() => {})
    return () => { cancel = true }
  }, [])

  function setNode(node) {
    areaRef.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }

  function remember(event) {
    setCaret(event.target.selectionStart || 0)
  }

  const issues = useMemo(
    () => spellIssues(value, dict, knownNames, focused),
    [value, dict, knownNames, focused]
  )
  const active = issues.find((issue) => caret >= issue.start && caret <= issue.end)
  const ordered = active ? [active, ...issues.filter((issue) => issue.start !== active.start)] : issues
  const marked = useMemo(() => new Set(issues.map((issue) => issue.start)), [issues])

  const parts = []
  if (value) {
    const pattern = /[A-Za-z]+(?:['’][A-Za-z]+)?/g
    let last = 0
    for (const match of value.matchAll(pattern)) {
      if (match.index > last) parts.push({ text: value.slice(last, match.index), start: last, bad: false })
      parts.push({ text: match[0], start: match.index, bad: marked.has(match.index) })
      last = match.index + match[0].length
    }
    if (last < value.length) parts.push({ text: value.slice(last), start: last, bad: false })
  }

  function replace(issue, suggestion) {
    const next = applySuggestion(value, issue, suggestion)
    const pos = issue.start + suggestion.length
    onChange(next)
    requestAnimationFrame(() => {
      const el = areaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(pos, pos)
      setCaret(pos)
    })
  }

  return (
    <div className="spell">
      <div className="spell-wrap">
        <div ref={backRef} className="spell-back" aria-hidden="true">
          {parts.map((part) => (
            <span key={part.start} className={part.bad ? 'spell-bad' : undefined}>{part.text}</span>
          ))}
        </div>
        <textarea
          id={id}
          ref={setNode}
          className="spell-input"
          value={value}
          rows={rows}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-label={ariaLabel}
          lang="en"
          spellCheck={false}
          autoCapitalize="sentences"
          autoCorrect="on"
          onChange={(event) => {
            remember(event)
            onChange(event.target.value)
          }}
          onSelect={remember}
          onKeyUp={remember}
          onClick={remember}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onScroll={(event) => {
            if (backRef.current) backRef.current.scrollTop = event.currentTarget.scrollTop
          }}
          onPaste={onPaste}
        />
      </div>
      {issues.length > 0 && (
        <div className="spell-hints" aria-live="polite">
          {ordered.slice(0, 4).map((issue) => (
            <div className={issue === active ? 'spell-hint on' : 'spell-hint'} key={issue.start}>
              <span className="wrong">{issue.word}</span>
              {issue.suggestions.length > 0 ? issue.suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => replace(issue, suggestion)}
                >
                  {suggestion}
                </button>
              )) : <span className="help">No suggestion</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
})

export default SpellArea
