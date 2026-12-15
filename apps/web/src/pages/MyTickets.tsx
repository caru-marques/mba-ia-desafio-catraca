import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatDate } from '../format';
import { navigate } from '../router';
import { useSession } from '../session';
import { StatusLabel } from '../StatusLabel';

interface Ticket {
  id: string;
  eventId: string;
  code: string;
  status: string;
  priceCents: number;
  checkedIn: boolean;
  createdAt: string;
  event: {
    id: string;
    name: string;
    startsAt: string;
    location: string;
  };
}

export function MyTickets() {
  const { user, loading, logout } = useSession();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [error, setError] = useState('');

  async function load() {
    try {
      const res = await api<{ tickets: Ticket[] }>('/me/tickets');
      setTickets(res.tickets);
    } catch {
      setError('Não foi possível carregar seus ingressos.');
    }
  }

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate('/account');
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user]);

  if (loading) {
    return (
      <main className="shell">
        <p>Carregando…</p>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <h1>Meus ingressos</h1>
        <div className="topbar-actions">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            Vitrine
          </a>{' '}
          <a
            href="#"
            onClick={async (e) => {
              e.preventDefault();
              await logout();
              navigate('/');
            }}
          >
            Sair
          </a>
        </div>
      </header>

      <p>
        Conectado como <strong>{user?.name}</strong> ({user?.email})
      </p>
      <p className="seats">
        O status é atualizado em alguns segundos após a compra — recarregue a página para ver.
      </p>

      {error && <p className="error">{error}</p>}
      {!error && tickets.length === 0 && (
        <p>Você ainda não comprou ingressos.</p>
      )}

      <ul className="event-list">
        {tickets.map((t) => (
          <li key={t.id} className="event-card">
            <h3>{t.event.name}</h3>
            <p>
              {formatDate(t.event.startsAt)} · {t.event.location}
            </p>
            <p>
              <StatusLabel status={t.status} />
            </p>
            <p>
              Código: <span className="ticket-code">{t.code}</span>
            </p>
          </li>
        ))}
      </ul>
    </main>
  );
}
