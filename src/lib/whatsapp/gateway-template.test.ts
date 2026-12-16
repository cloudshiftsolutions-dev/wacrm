import { describe, expect, it } from 'vitest'

import type { MessageTemplate } from '@/types'

import { gatewayTemplateMessage } from './gateway-template'

const base = {
  id: 't1',
  name: 'order_ready',
  category: 'UTILITY',
  language: 'en',
  body_text: 'Hi {{1}}, your order {{2}} is ready.',
} as unknown as MessageTemplate

describe('gatewayTemplateMessage', () => {
  it('fills in the body variables', () => {
    expect(gatewayTemplateMessage(base, { body: ['Priya', '#42'] })).toEqual({
      text: 'Hi Priya, your order #42 is ready.',
      media: null,
    })
  })

  it('adds a bold header, italic footer and numbered buttons', () => {
    const template = {
      ...base,
      header_type: 'text',
      header_content: 'Order {{1}}',
      footer_text: "Sindhu's Pickles",
      buttons: [
        { type: 'QUICK_REPLY', text: 'Thanks' },
        { type: 'URL', text: 'Track', url: 'https://example.com/t' },
      ],
    } as MessageTemplate
    expect(gatewayTemplateMessage(template, { body: ['Priya', '#42'], headerText: '#42' }).text).toBe(
      "*Order #42*\n\nHi Priya, your order #42 is ready.\n\n_Sindhu's Pickles_\n\n1. Thanks\n2. Track: https://example.com/t",
    )
  })

  it('sends a header picture with the text as its caption', () => {
    const template = {
      ...base,
      header_type: 'image',
      header_media_url: 'https://example.com/a.jpg',
    } as MessageTemplate
    expect(gatewayTemplateMessage(template, { body: ['Priya', '#42'] }).media).toEqual({
      kind: 'image',
      link: 'https://example.com/a.jpg',
    })
  })

  it('leaves an unfilled variable visible', () => {
    expect(gatewayTemplateMessage(base, { body: ['Priya'] }).text).toBe('Hi Priya, your order {{2}} is ready.')
  })
})
