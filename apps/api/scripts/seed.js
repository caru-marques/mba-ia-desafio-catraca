'use strict';

const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const USERS = [
  { id: 'usr_org_a', email: 'org-a@catraca.test', password: 'senha-org-a', name: 'Organizador A', role: 'organizer' },
  { id: 'usr_org_b', email: 'org-b@catraca.test', password: 'senha-org-b', name: 'Organizador B', role: 'organizer' },
  { id: 'usr_participante', email: 'participante@catraca.test', password: 'senha-participante', name: 'Participante Seed', role: 'participant' },
];

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  for (const u of USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             name = EXCLUDED.name,
             role = EXCLUDED.role`,
      [u.id, u.email, hash, u.name, u.role]
    );
    console.log('seeded', u.email, 'as', u.role);
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
