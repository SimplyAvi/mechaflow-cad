/* How to reach a shop, always in view: the phone number and email as they were recorded, with
 * links that open the phone or mail app and buttons that copy them. Only a number or an address
 * that looks like one becomes a link, so a typo is shown as text and never turned into a link
 * that does something else. */

import { useEffect, useRef, useState } from 'react';
import type { Shop } from './schema';
import './shopParts.css';

/** A number a phone can dial, or null when what was typed is not one. */
export function dialLink(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, '');
  return /^\+?\d{3,15}$/.test(digits) ? `tel:${digits}` : null;
}
export function mailLink(email: string): string | null {
  return /^[^\s@<>"?&#%]+@[^\s@<>"?&#%]+\.[^\s@<>"?&#%]+$/.test(email) ? `mailto:${email}` : null;
}

export function ShopContact({ shop }: { shop: Pick<Shop, 'name' | 'phone' | 'email' | 'url'> }) {
  const [said, setSaid] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (what: string, value: string) => {
    clearTimeout(timer.current);
    try {
      if (!navigator.clipboard) throw Error('No clipboard.');
      await navigator.clipboard.writeText(value);
      setSaid(`Copied ${what} of ${shop.name}.`);
    } catch {
      setSaid(`Could not copy. Select the ${what} and copy it.`);
    }
    timer.current = setTimeout(() => setSaid(''), 4000);
  };

  const phone = shop.phone, email = shop.email;
  const dial = phone ? dialLink(phone) : null, mail = email ? mailLink(email) : null;
  const row = (what: 'phone number' | 'email', verb: string, value: string, href: string | null) => <span className="shop-contact-item">
    {href ? <a href={href}>{verb} {value}</a> : <span>{value}</span>}
    <button type="button" onClick={() => void copy(what, value)}>Copy{' '}<span className="sr-only">{what} of {shop.name}</span></button>
  </span>;

  return <div className="shop-contact" role="group" aria-label={`Contact ${shop.name}`}>
    {phone && row('phone number', 'Call', phone, dial)}
    {email && row('email', 'Email', email, mail)}
    {shop.url && <a className="shop-contact-site" href={shop.url} target="_blank" rel="noreferrer">Website{' '}<span className="sr-only">of {shop.name}, opens in a new tab</span></a>}
    {!phone && !email && !shop.url && <span className="shop-contact-none">No phone, email or website recorded. Add them in the shop directory.</span>}
    <span className="shop-contact-said" role="status">{said}</span>
  </div>;
}
