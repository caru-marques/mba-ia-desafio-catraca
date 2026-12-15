import { randomInt } from 'crypto';

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
// Alfabeto sem caracteres ambíguos (0/O/1/I) para códigos legíveis.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomString(alphabet: string, len: number): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[randomInt(alphabet.length)];
  }
  return out;
}

export function newEventId(): string {
  return `evt_${randomString(BASE36, 6)}`;
}

export function newUserId(): string {
  return `usr_${randomString(BASE36, 10)}`;
}

export function newTicketId(): string {
  return `tkt_${randomString(BASE36, 6)}`;
}

/** Código público do ingresso (8 caracteres, exibido no QR/checagem). */
export function newTicketCode(): string {
  return randomString(CODE_ALPHABET, 8);
}

export function isValidCardNumber(card: string): boolean {
  return /^\d{16}$/.test(card);
}
