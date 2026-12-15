import { pool } from '../db';
import { EventRow } from './events';

/** Métricas do painel de um evento (R12). */
export interface DashboardMetrics {
  confirmed: number;
  pending: number;
  checkedIn: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

interface AggregateRow {
  confirmed: number;
  pending: number;
  checked_in: number;
  refunded: number;
  revenue_cents: number;
}

/**
 * Agrega os números do painel (R12), contando as vendas da vitrine e da API
 * indistintamente (a tabela `tickets` não distingue canal).
 *
 * - Confirmados: `confirmed` (inclusive os que já passaram pelo check-in).
 * - Pendentes: `pending`.
 * - Check-ins: `confirmed` com `checked_in = true` (flag de F6).
 * - Estornados: `refunded`.
 * - Receita: soma de `price_cents` dos `confirmed` — `price_cents` é o snapshot
 *   do preço no momento de cada compra (R03/R12).
 * - Vagas disponíveis: conforme R05; zero em evento cancelado.
 */
export async function computeDashboard(
  event: EventRow,
): Promise<DashboardMetrics> {
  const { rows } = await pool.query<AggregateRow>(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'confirmed')::int                     AS confirmed,
       COUNT(*) FILTER (WHERE status = 'pending')::int                       AS pending,
       COUNT(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int      AS checked_in,
       COUNT(*) FILTER (WHERE status = 'refunded')::int                      AS refunded,
       COALESCE(SUM(price_cents) FILTER (WHERE status = 'confirmed'), 0)::int AS revenue_cents
     FROM tickets
     WHERE event_id = $1`,
    [event.id],
  );

  const agg = rows[0] ?? {
    confirmed: 0,
    pending: 0,
    checked_in: 0,
    refunded: 0,
    revenue_cents: 0,
  };

  const occupied = agg.confirmed + agg.pending;
  const availableSeats =
    event.status === 'cancelled'
      ? 0
      : Math.max(0, event.capacity - occupied);

  return {
    confirmed: agg.confirmed,
    pending: agg.pending,
    checkedIn: agg.checked_in,
    availableSeats,
    revenueCents: agg.revenue_cents,
    refunded: agg.refunded,
  };
}
