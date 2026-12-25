import { describe, expect, it } from 'vitest'
import { inrCost, inrRates, priceFor } from './cost'

describe('AI cost in rupees', () => {
  it('prices a model by its OpenRouter id, ignoring the vendor and :free', () => {
    expect(priceFor('deepseek/deepseek-v4.1-flash:free')).toEqual([0.13, 0.59])
    expect(priceFor('deepseek-v4.1-flash')).toEqual([0.13, 0.59])
  })

  it('prices an unknown model like the default one', () => {
    expect(priceFor('some-other-model')).toEqual([0.13, 0.59])
    expect(priceFor(null)).toEqual([0.13, 0.59])
  })

  it('converts tokens to rupees with the 35% buffer', () => {
    // 1M in + 1M out = $0.72, x 88 x 1.35 = ₹85.54
    expect(inrCost(1_000_000, 1_000_000, 'deepseek-v4.1-flash')).toBe(85.54)
    expect(inrCost(0, 0, 'deepseek-v4.1-flash')).toBe(0)
    expect(inrRates('deepseek-v4.1-flash')).toEqual({ in: 15.44, out: 70.09 })
  })
})
