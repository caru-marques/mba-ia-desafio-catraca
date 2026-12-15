import { pool } from '../db';
import { EVENT_COLUMNS, EventRow } from './events';

/** O evento não pode ser cancelado (inexistente, rascunho ou já cancelado). */
export class EventNotCancellableError extends Error {
  constructor() {
    super('event is not cancellable');
    this.name = 'EventNotCancellableError';
  }
}

/**
 * Cancela um evento publicado (R11), de forma atômica:
 *
 * - trava a linha do evento com `SELECT ... FOR UPDATE` (mesmo padrão de R07)
 *   e só prossegue se `status === 'published'`, senão `EventNotCancellableError`;
 * - marca o evento `cancelled` (`cancelled_at = now()`);
 * - transiciona, na mesma transação, `confirmed → refunded` e `pending → cancelled`;
 * - ingressos `declined` (e demais terminais) não são tocados.
 *
 * As transições ficam observáveis imediatamente após o `COMMIT` (≤ 10 s do brief).
 * O lock serializa o cancelamento com compras simultâneas: uma compra em andamento
 * termina antes (o ingresso entra na transição) ou é rejeitada depois
 * (`status !== 'published'`), nunca deixando ingresso fora das transições.
 */
export async function cancelEvent(eventId: string): Promise<EventRow> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const eventRes = await client.query<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1 FOR UPDATE`,
      [eventId],
    );
    const event = eventRes.rows[0];
    if (!event || event.status !== 'published') {
      await client.query('ROLLBACK');
      throw new EventNotCancellableError();
    }

    const updated = await client.query<EventRow>(
      `UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1 RETURNING ${EVENT_COLUMNS}`,
      [eventId],
    );

    await client.query(
      `UPDATE tickets SET status = 'refunded', updated_at = now()
        WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    await client.query(
      `UPDATE tickets SET status = 'cancelled', updated_at = now()
        WHERE event_id = $1 AND status = 'pending'`,
      [eventId],
    );

    await client.query('COMMIT');
    return updated.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
