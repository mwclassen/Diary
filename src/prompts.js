const PROMPTS = [
  'What did you notice today?',
  'Something small you want them to know.',
  'What made you smile?',
  'A moment you do not want to forget.',
  'How does the day feel so far?',
  'What are you looking forward to?',
  'Something you saw, heard, or tasted.',
  'A thought you have not said out loud.',
  'What felt good today?',
  'Where did your mind wander?',
  'One thing you are glad they did.',
  'A sentence from your day.',
  'What would you tell them if they were beside you?',
  'The weather, the room, the light.'
]

export function promptFor(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0)
  const day = Math.floor((date - start) / 86400000)
  return PROMPTS[day % PROMPTS.length]
}
