import { buildApp } from './app';
import { config } from './config';
import { registerTicketDecisionApplier } from './lib/tickets';

async function main(): Promise<void> {
  const app = buildApp();
  // F3 conecta o seam de F4 à transição real de status do ingresso (R08).
  registerTicketDecisionApplier();
  await app.listen({ port: config.port, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
