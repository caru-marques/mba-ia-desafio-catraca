import { FormEvent, useEffect, useState } from 'react';
import { ApiError, api, post } from '../api';
import { formatDate, formatPrice } from '../format';
import { navigate } from '../router';
import { useSession } from '../session';

interface EventSummary {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  priceCents: number;
  availableSeats: number;
}

function BuyForm({ eventId }: { eventId: string }) {
  const [cardNumber, setCardNumber] = useState('');
  const [error, setError] = useState('');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await post('/purchases', { eventId, cardNumber });
      navigate('/me/tickets');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Ingressos esgotados.');
      } else if (err instanceof ApiError && err.status === 400) {
        setError('Cartão inválido: informe 16 dígitos.');
      } else {
        setError('Erro ao comprar.');
      }
    }
  }

  return (
    <form className="buy-form" onSubmit={onSubmit}>
      <input
        type="text"
        inputMode="numeric"
        maxLength={16}
        pattern="\d{16}"
        placeholder="Número do cartão (16 dígitos)"
        value={cardNumber}
        onChange={(e) => setCardNumber(e.target.value)}
        required
      />
      <button type="submit">Comprar</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export function Storefront() {
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [error, setError] = useState('');
  const { user, loading } = useSession();

  useEffect(() => {
    api<{ events: EventSummary[] }>('/events')
      .then((res) => setEvents(res.events))
      .catch(() => setError('Não foi possível carregar a vitrine.'));
  }, []);

  const isOrganizer = user?.role === 'organizer';
  const isParticipant = user?.role === 'participant';

  return (
    <main className="shell">
      <header className="topbar">
        <h1>Catraca</h1>
        <div className="topbar-actions">
          {isOrganizer ? (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate('/manage');
              }}
            >
              Área do organizador
            </a>
          ) : isParticipant ? (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate('/me/tickets');
              }}
            >
              Meus ingressos
            </a>
          ) : (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate('/account');
              }}
            >
              Criar conta / Entrar
            </a>
          )}
          {!isOrganizer && !loading && (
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
            <p className="seats">
              {ev.availableSeats} {ev.availableSeats === 1 ? 'vaga' : 'vagas'} disponíveis
            </p>
            {ev.availableSeats === 0 ? (
              <p className="soldout">Ingressos esgotados</p>
            ) : isParticipant ? (
              <BuyForm eventId={ev.id} />
            ) : (
              <p>
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/account');
                  }}
                >
                  Criar conta / Entrar para comprar
                </a>
              </p>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
