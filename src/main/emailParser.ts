import path from 'node:path'
import fs from 'node:fs'
import { app } from 'electron'
import MsgReaderModule from '@kenjiuno/msgreader'
import { simpleParser } from 'mailparser'
import { getDb } from './db'
import type { Email } from '../shared/types'

// Handle both CJS and ESM default-export interop
const MsgReader: any = (MsgReaderModule as any).default ?? MsgReaderModule

export interface ParsedEmail {
  subject: string
  sender: string
  received_at: string | null
  body_text: string
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function parseEmailBuffer(buffer: Buffer, fileName: string): Promise<ParsedEmail> {
  const ext = path.extname(fileName).toLowerCase()
  if (ext === '.msg') {
    const reader = new MsgReader(buffer)
    const data = reader.getFileData()
    const senderName = data.senderName ?? ''
    const senderEmail = data.senderEmail ?? data.senderSmtpAddress ?? ''
    const sender = senderName && senderEmail ? `${senderName} <${senderEmail}>` : senderName || senderEmail || 'Unknown'
    let body: string = data.body ?? ''
    if (!body && data.bodyHtml) body = htmlToText(String(data.bodyHtml))
    const received = data.messageDeliveryTime ?? data.clientSubmitTime ?? null
    return {
      subject: data.subject ?? '(no subject)',
      sender,
      received_at: received ? new Date(received).toISOString() : null,
      body_text: body
    }
  }
  if (ext === '.eml') {
    const parsed = await simpleParser(buffer)
    return {
      subject: parsed.subject ?? '(no subject)',
      sender: parsed.from?.text ?? 'Unknown',
      received_at: parsed.date ? parsed.date.toISOString() : null,
      body_text: parsed.text ?? (parsed.html ? htmlToText(parsed.html) : '')
    }
  }
  throw new Error(`Unsupported email file type: ${fileName} (expected .msg or .eml)`)
}

function emailsDir(): string {
  const dir = path.join(app.getPath('userData'), 'emails')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export async function importEmailBuffer(buffer: Buffer, fileName: string): Promise<Email> {
  const parsed = await parseEmailBuffer(buffer, fileName)
  const db = getDb()
  const info = db
    .prepare('INSERT INTO emails (subject, sender, received_at, body_text) VALUES (?, ?, ?, ?)')
    .run(parsed.subject, parsed.sender, parsed.received_at, parsed.body_text)
  const id = Number(info.lastInsertRowid)

  const ext = path.extname(fileName).toLowerCase() || '.msg'
  const rawPath = path.join(emailsDir(), `email-${id}${ext}`)
  fs.writeFileSync(rawPath, buffer)
  db.prepare('UPDATE emails SET raw_path = ? WHERE id = ?').run(rawPath, id)

  return db.prepare('SELECT * FROM emails WHERE id = ?').get(id) as Email
}
