import type { MessageTemplate } from '@/types'

import { renderTemplateBody } from './template-body'

/**
 * A template turned into an ordinary WhatsApp message, for the WA-AKG
 * gateway (which has no Meta templates). `media` is set when the template
 * has an image, video or document header; the text then goes as its
 * caption.
 */
export interface GatewayTemplateMessage {
  text: string
  media: { kind: 'image' | 'video' | 'document'; link: string } | null
}

export interface GatewayTemplateValues {
  body?: string[]
  headerText?: string
  headerMediaUrl?: string | null
}

/**
 * Header in bold, the body with its variables filled in, the footer in
 * italics, then the buttons as a numbered list (links and phone numbers
 * written out, since a linked device can't send real buttons).
 */
export function gatewayTemplateMessage(
  template: MessageTemplate,
  values: GatewayTemplateValues,
): GatewayTemplateMessage {
  const lines: string[] = []
  const kind = template.header_type
  if (kind === 'text' && template.header_content) {
    const header = renderTemplateBody(template.header_content, values.headerText ? [values.headerText] : [])
    lines.push(`*${header}*`, '')
  }
  lines.push(renderTemplateBody(template.body_text ?? '', values.body ?? []))
  if (template.footer_text) lines.push('', `_${template.footer_text}_`)

  const buttons = (template.buttons ?? []).map((b) => {
    if (b.type === 'URL') return `${b.text}: ${b.url}`
    if (b.type === 'PHONE_NUMBER') return `${b.text}: ${b.phone_number}`
    if (b.type === 'COPY_CODE') return `${b.text}: ${b.example}`
    return b.text
  })
  if (buttons.length) {
    lines.push('')
    buttons.forEach((b, i) => lines.push(`${i + 1}. ${b}`))
  }

  const link =
    kind && kind !== 'text' ? (values.headerMediaUrl ?? template.header_media_url ?? '') : ''
  return {
    text: lines.join('\n').trim(),
    media: link && kind && kind !== 'text' ? { kind, link } : null,
  }
}
