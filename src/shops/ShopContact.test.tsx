// How to reach a shop: links that open the phone or mail app and buttons that copy. Every shop is synthetic test data.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { dialLink, mailLink, ShopContact } from './ShopContact';

afterEach(cleanup);
const shop = { name: 'Synthetic Counter (test data)', phone: '+1 (555) 010-0102', email: 'counter@example.invalid', url: 'https://example.invalid' };

describe('a shop’s contact', () => {
  it('turns only a dialable number and a plain address into links', () => {
    expect(dialLink('+1 (555) 010-0102')).toBe('tel:+15550100102');
    expect(dialLink('555 0100')).toBe('tel:5550100');
    expect(dialLink('ask for Sam')).toBeNull();
    expect(dialLink('12')).toBeNull();
    expect(mailLink('counter@example.invalid')).toBe('mailto:counter@example.invalid');
    expect(mailLink('a@b.c?cc=someone@else.com')).toBeNull();
    expect(mailLink('not an address')).toBeNull();
  });

  it('calls, writes, opens the website and copies', async () => {
    const user = userEvent.setup();
    render(<ShopContact shop={shop} />);
    expect(screen.getByRole('link', { name: 'Call +1 (555) 010-0102' })).toHaveAttribute('href', 'tel:+15550100102');
    expect(screen.getByRole('link', { name: 'Email counter@example.invalid' })).toHaveAttribute('href', 'mailto:counter@example.invalid');
    expect(screen.getByRole('link', { name: /Website of Synthetic Counter.*opens in a new tab/ })).toHaveAttribute('rel', 'noreferrer');
    await user.click(screen.getByRole('button', { name: 'Copy email of Synthetic Counter (test data)' }));
    expect(await navigator.clipboard.readText()).toBe('counter@example.invalid');
    expect(screen.getByRole('status')).toHaveTextContent('Copied email of Synthetic Counter (test data).');
  });

  it('shows what is not a number or an address as text, copyable, and never as a link', () => {
    render(<ShopContact shop={{ ...shop, phone: 'ask for Sam', email: 'see website' }} />);
    expect(screen.queryByRole('link', { name: /Call|Email/ })).toBeNull();
    expect(screen.getByText('ask for Sam')).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Copy/ })).toHaveLength(2);
  });

  it('says so when nothing is recorded', () => {
    render(<ShopContact shop={{ ...shop, phone: '', email: '', url: '' }} />);
    expect(screen.getByText('No phone, email or website recorded. Add them in the shop directory.')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
