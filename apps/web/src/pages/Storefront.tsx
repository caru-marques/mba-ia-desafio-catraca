import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatDate, formatPrice } from '../format';
import { navigate } from '../router';
import { useSession } from '../session';

interface EventSummary {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  priceCents: number;
}

export function Storefront() {
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [error, setError] = useState('');
  const { user } = useSession();

  useEffect(() => {
    api<{ events: EventSummary[] }>('/events')
      .then((res) => setEvents(res.events))
      .catch(() => setError('Não foi possível carregar a vitrine.'));
  }, []);

  return (
    <main className="shell">
      <header className="topbar">
        <h1>Catraca</h1>
        <div className="topbar-actions">
          {user?.role === 'organizer' ? (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate('/manage');
              }}
            >
              Área do organizador
            </a>
          ) : (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate('/login');
              }}
            >
              Entrar como organizador
            </a>
          )}
        </div>
      </header>

      <h2>Próximos eventos</h2>
      {error && <p className="error">{error}</p>}
      {events.length === 0 && !error && (
        <p>Nenhum evento publicado por enquanto.</p>
      )}
      <ul className="event-list">
        {events.map((ev) => (
          <li key={ev.id} className="event-card">
            <h3>{ev.name}</h3>
            <p>
              {formatDate(ev.startsAt)} · {ev.location}
            </p>
            <p className="price">{formatPrice(ev.priceCents)}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
