import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Os testes de integração compartilham o mesmo banco (`catraca_test`) e
    // fazem TRUNCATE em fixtures. Executar um arquivo por vez evita corrida
    // entre suites e mantém os gates determinísticos.
    fileParallelism: false,
  },
});
