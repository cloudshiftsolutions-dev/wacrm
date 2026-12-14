import JsBarcode from 'jsbarcode';
import type { OrderDetail } from './types';

/** Who the parcel is from. Kept on this device, separately for each business. */
export type Sender = { name: string; address: string; phone: string };
export const EMPTY_SENDER: Sender = { name: '', address: '', phone: '' };

const storageKey = (businessId: string) => `genesis:label-sender:${businessId}`;

export function loadSender(businessId: string, fallbackName: string): Sender {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(businessId)) ?? 'null');
    if (saved && typeof saved === 'object') return { ...EMPTY_SENDER, ...saved };
  } catch {
    // Private mode or damaged value: start empty.
  }
  return { ...EMPTY_SENDER, name: fallbackName };
}

export function saveSender(businessId: string, sender: Sender): void {
  try {
    localStorage.setItem(storageKey(businessId), JSON.stringify(sender));
  } catch {
    // Printing still works; the details just aren't remembered.
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "919840012345" → "98400 12345"; WhatsApp's internal ids are not phone numbers. */
export function labelPhone(raw: string | null | undefined): string {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!/^(91)?\d{10}$/.test(digits)) return '';
  const local = digits.slice(-10);
  return `${local.slice(0, 5)} ${local.slice(5)}`;
}

/** A 4×6 inch label. `barcode` is SVG markup made by this module. */
export function labelHtml(order: OrderDetail, sender: Sender, barcode: string): string {
  const to = order.shipping_address;
  if (!to) throw new Error('This order has no delivery address.');
  const e = escapeHtml;
  const lines = (parts: (string | null | undefined)[]) =>
    parts.filter((p): p is string => !!p && p.trim() !== '').map(e).join('<br>');
  // What fits on the label at a readable size; the rest is counted, never dropped silently.
  const shown = order.items.slice(0, 10);
  const more = order.items.length - shown.length;
  const rows = shown
    .map((i) => `<tr><td>${e([i.product || i.sku, i.size].filter(Boolean).join(' '))}</td><td>${i.qty}</td></tr>`)
    .join('');
  const pieces = order.items.reduce((n, i) => n + i.qty, 0);
  const toPhone = labelPhone(order.customer.phone);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Label ${e(order.id)}</title><style>
@page{size:4in 6in;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{width:4in;height:6in;padding:.16in;font:9.5pt/1.3 Arial,Helvetica,sans-serif;color:#000;background:#fff;display:flex;flex-direction:column;gap:.1in;overflow:hidden}
h1{font-size:8pt;font-weight:700;margin-bottom:2pt}
.to{border:1.5pt solid #000;padding:.1in;font-size:13pt;line-height:1.25;overflow-wrap:anywhere}
.to b{font-size:15pt}
.from{overflow-wrap:anywhere}
.items{flex:1;min-height:0;overflow:hidden;border-top:1pt solid #000;padding-top:.06in}
table{width:100%;border-collapse:collapse;font-size:8.5pt}
td{padding:1.5pt 0;vertical-align:top}
td:last-child{text-align:right;width:.5in;font-weight:700}
.code{text-align:center;border-top:1pt solid #000;padding-top:.06in}
.code svg{max-width:100%;height:.5in;display:block;margin:0 auto}
</style></head><body>
<section class="to"><h1>DELIVER TO</h1><b>${e(to.name || order.customer.name || '')}</b><br>${lines([to.line1, to.line2, `${to.city} ${to.pincode}`])}${toPhone ? `<br><b>${toPhone}</b>` : ''}</section>
<section class="from"><h1>FROM</h1><b>${e(sender.name)}</b><br>${lines(sender.address.split('\n'))}${sender.phone.trim() ? `<br>${e(sender.phone.trim())}` : ''}</section>
<section class="items"><table>${rows}${more > 0 ? `<tr><td>and ${more} more</td><td></td></tr>` : ''}<tr><td><b>Total pieces</b></td><td>${pieces}</td></tr></table></section>
<section class="code">${barcode}<b>${e(order.id)}</b></section>
</body></html>`;
}

function barcodeSvg(code: string): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, code, { format: 'CODE128', displayValue: false, margin: 0, height: 48, width: 1.6 });
  return svg.outerHTML;
}

export function printLabel(order: OrderDetail, sender: Sender): void {
  const html = labelHtml(order, sender, barcodeSvg(order.id));
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:4in;height:6in;left:-9999px;top:0;border:0';
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return frame.remove();
    win.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 500));
    win.focus();
    win.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
