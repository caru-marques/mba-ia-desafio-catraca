import { pool } from '../db';
import { EventRow } from './events';

/** Mensagens possíveis do check-in, na ordem exata de R10. */
export type CheckInMessage =
  | 'Ingresso inválido para este evento'
  | 'Evento cancelado'
  | 'Ingresso não confirmado'
  | 'Ingresso já utilizado'
  | 'Entrada liberada';

interface TicketCheckRow {
  id: string;
  status: string;
  checked_in: boolean;
}

/**
 * Valida o código de ingresso na ordem exata de R10.
 *
 * A primeira situação verdadeira da lista define a mensagem:
 *   1. código não existe ou é de outro evento → "Ingresso inválido para este evento"
 *   2. evento cancelado → "Evento cancelado"
 *   3. ingresso não confirmado → "Ingresso não confirmado"
 *   4. já passou pelo check-in → "Ingresso já utilizado"
 *   5. nenhuma das anteriores → "Entrada liberada"
 *
 * O check-in NÃO é um status: só "Entrada liberada" escreve `checked_in = true`
 * (flag à parte do `status` do ingresso).
 */
export async function checkIn(
  event: EventRow,
  code: string,
): Promise<CheckInMessage> {
  // 1 — código não existe ou é de outro evento (consulta por code + event_id).
  const { rows } = await pool.query<TicketCheckRow>(
    `SELECT id, status, checked_in FROM tickets WHERE code = $1 AND event_id = $2`,
    [code, event.id],
  );
  const ticket = rows[0];
  if (!ticket) {
    return 'Ingresso inválido para este evento';
  }

  // 2 — evento cancelado.
  if (event.status === 'cancelled') {
    return 'Evento cancelado';
  }

  // 3 — ingresso não confirmado.
  if (ticket.status !== 'confirmed') {
    return 'Ingresso não confirmado';
  }

  // 4 — já passou pelo check-in.
  if (ticket.checked_in) {
    return 'Ingresso já utilizado';
  }

  // 5 — libera a entrada.
  await pool.query(
    `UPDATE tickets SET checked_in = true, updated_at = now() WHERE id = $1`,
    [ticket.id],
  );
  return 'Entrada liberada';
}
