import { ApiError } from './_lib/errors.js'
import { body, handle, json } from './_lib/http.js'
import { chat, checkRate, cleanMessages } from './_lib/chat.js'

/** The site asks this first so the Help button only appears when chat is really switched on. */
export const GET = () => json({ enabled: !!process.env.VENICE_API_KEY && process.env.CHAT_ENABLED !== '0', email: process.env.SUPPORT_EMAIL || null })

export const POST = (req: Request) =>
  handle(async () => {
    if (process.env.CHAT_ENABLED === '0') throw new ApiError(503, 'chat_disabled', 'Chat is turned off right now.')
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
    checkRate(ip)
    const b = await body(req)
    const messages = cleanMessages(b.messages)
    return json({ reply: await chat(messages, b.in_app === true) })
  })
