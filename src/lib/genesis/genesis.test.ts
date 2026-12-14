import { describe, expect, it } from 'vitest';
import { errorMessage } from './client';
import { isIndianMobile, statusLabel, statusTone, toPaise } from './format';
import { labelHtml, labelPhone } from './packing-label';
import type { OrderDetail } from './types';

describe('toPaise', () => {
  it('reads rupees without rounding errors', () => {
    expect(toPaise('299.50')).toBe(29950);
    expect(toPaise(' 60 ')).toBe(6000);
    expect(toPaise('0')).toBe(0);
    expect(toPaise('1.1')).toBe(110);
  });
  it('refuses anything that is not a plain amount', () => {
    for (const bad of ['', '-5', '1,000', '1.234', '1e3', 'abc']) expect(toPaise(bad)).toBeNull();
  });
});

describe('labels and phones', () => {
  it('turns status codes into words and tones', () => {
    expect(statusLabel('READY_TO_DISPATCH')).toBe('Ready to dispatch');
    expect(statusTone('PAID')).toBe('good');
    expect(statusTone('SOMETHING_NEW')).toBe('neutral');
  });
  it('accepts Indian mobiles only', () => {
    expect(isIndianMobile('+91 98400 12345')).toBe(true);
    expect(isIndianMobile('12345')).toBe(false);
  });
});

describe('errorMessage', () => {
  it('reads each shape Genesis uses', () => {
    expect(errorMessage({ detail: 'No stock' }, 409)).toBe('No stock');
    expect(errorMessage({ detail: [{ loc: ['body', 'city'], msg: 'is too short' }] }, 422)).toBe(
      'city is too short'
    );
    expect(
      errorMessage({ detail: { message: 'Fix these', problems: [{ message: 'Only 2 left' }] } }, 409)
    ).toBe('Fix these · Only 2 left');
    expect(errorMessage(null, 500)).toBe('Request failed (500)');
  });
});

describe('packing label', () => {
  const order = {
    id: 'A-1',
    customer: { name: 'Test', phone: '919840012345' },
    items: Array.from({ length: 12 }, (_, i) => ({ sku: `S${i}`, product: `Item ${i}`, size: '', qty: 2 })),
    shipping_address: { name: '<b>Anu</b>', line1: '1 "Main" St', line2: null, city: 'Chennai', pincode: '600001' },
  } as unknown as OrderDetail;
  const sender = { name: 'Shop & Co', address: 'Line 1\nLine 2', phone: '' };

  it('escapes customer text and counts items that do not fit', () => {
    const html = labelHtml(order, sender, '<svg></svg>');
    expect(html).not.toContain('<b>Anu</b>');
    expect(html).toContain('&lt;b&gt;Anu&lt;/b&gt;');
    expect(html).toContain('Shop &amp; Co');
    expect(html).toContain('and 2 more');
    expect(html).toContain('<td>24</td>');
  });
  it('leaves out WhatsApp ids that are not phone numbers', () => {
    expect(labelPhone('919840012345')).toBe('98400 12345');
    expect(labelPhone('12345678901234567@lid')).toBe('');
  });
});
