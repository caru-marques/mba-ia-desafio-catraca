import { describe, it, expect } from 'vitest';
import {
  newEventId,
  newTicketId,
  newTicketCode,
  isValidCardNumber,
} from '../src/lib/ids';

describe('ids', () => {
  it('gera ids de evento com prefixo evt_', () => {
    expect(newEventId()).toMatch(/^evt_[0-9a-z]{6}$/);
  });

  it('gera ids de ingresso com prefixo tkt_', () => {
    expect(newTicketId()).toMatch(/^tkt_[0-9a-z]{6}$/);
  });

  it('gera códigos de ingresso com 8 caracteres sem ambíguos', () => {
    expect(newTicketCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });

  it('valida número de cartão de 16 dígitos', () => {
    expect(isValidCardNumber('4242424242424242')).toBe(true);
    expect(isValidCardNumber('123')).toBe(false);
    expect(isValidCardNumber('424242424242424a')).toBe(false);
  });
});
