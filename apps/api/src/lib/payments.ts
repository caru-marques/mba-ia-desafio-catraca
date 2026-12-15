import { config } from '../config';
import { isValidCardNumber } from './ids';

/** Corpo 202 devolvido pelo gateway simulado em `POST /charge`. */
export interface ChargeResult {
  accepted: boolean;
  ticketId: string;
  approved: boolean;
  delayMs: number;
}

/** Decisão assíncrona recebida via callback. */
export interface GatewayDecision {
  ticketId: string;
  approved: boolean;
  receivedAt: string;
}

/** Cartão fora de 16 dígitos: a compra é rejeitada antes de criar o ingresso. */
export class InvalidCardNumberError extends Error {
  constructor() {
    super('card number must have exactly 16 digits');
    this.name = 'InvalidCardNumberError';
  }
}

/** O gateway respondeu fora de 2xx. */
export class GatewayChargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GatewayChargeError';
  }
}

/** URL para onde o gateway devolve a decisão assíncrona. */
export function callbackUrl(): string {
  return `${config.apiCallbackBase}/internal/gateway/callback`;
}

/**
 * Inicia uma cobrança no gateway simulado.
 *
 * Valida o cartão ANTES de qualquer I/O: cartão fora de 16 dígitos lança
 * {@link InvalidCardNumberError} e nunca chama o gateway (R08 / brief do gateway).
 * Com cartão válido, faz `POST {gatewayUrl}/charge` com
 * `{ ticketId, cardNumber, callbackUrl }` e devolve o corpo `202`.
 */
export async function initiateCharge(
  ticketId: string,
  cardNumber: string,
): Promise<ChargeResult> {
  if (!isValidCardNumber(cardNumber)) {
    throw new InvalidCardNumberError();
  }

  const res = await fetch(`${config.gatewayUrl}/charge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ticketId, cardNumber, callbackUrl: callbackUrl() }),
  });

  if (!res.ok) {
    throw new GatewayChargeError(`gateway returned ${res.status}`);
  }

  return (await res.json()) as ChargeResult;
}

// ---------------------------------------------------------------------------
// Seam para F3 aplicar confirmed/declined no ingresso.
// F4 não toca o banco: o aplicador padrão grava a decisão em memória para o
// callback ser verificável antes de F3 conectar a transição real de status.
// ---------------------------------------------------------------------------

type DecisionApplier = (decision: GatewayDecision) => void | Promise<void>;

const recorded = new Map<string, GatewayDecision>();

let applier: DecisionApplier = (decision) => {
  recorded.set(decision.ticketId, decision);
};

/**
 * Ponto de extensão para F3: substitui o aplicador padrão por um que atualiza
 * o status do ingresso (`pending -> confirmed/declined`). F7 revalida estado
 * no mesmo seam para ignorar resposta tardia após cancelamento (R11).
 */
export function setGatewayDecisionApplier(fn: DecisionApplier): void {
  applier = fn;
}

/** Decisão já recebida por ticketId (somente no modo padrão, em memória). */
export function getRecordedDecision(
  ticketId: string,
): GatewayDecision | undefined {
  return recorded.get(ticketId);
}

/** Recebe a decisão do callback e a encaminha ao aplicador registrado. */
export async function handleGatewayDecision(
  ticketId: string,
  approved: boolean,
): Promise<GatewayDecision> {
  const decision: GatewayDecision = {
    ticketId,
    approved,
    receivedAt: new Date().toISOString(),
  };
  await applier(decision);
  return decision;
}
