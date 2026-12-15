import { FormEvent, useEffect, useState } from 'react';
import { ApiError, api, post } from '../api';
import { formatDate, formatPrice } from '../format';
import { navigate } from '../router';
import { useSession } from '../session';
import { StatusLabel } from '../StatusLabel';

interface Event {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
  status: string;
}

export function Organizer() {
  const { user, loading, logout } = useSession();
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');

  async function load() {
    try {
      const res = await api<{ events: Event[] }>('/organizer/events');
      setEvents(res.events);
    } catch {
      setError('Não foi possível carregar seus eventos.');
    }
  }

  useEffect(() => {
    if (loading) return;
    if (!user || user.role !== 'organizer') {
      navigate('/login');
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await post('/organizer/events', {
        name,
        startsAt: new Date(startsAt).toISOString(),
        location,
        capacity: Number(capacity),
        priceCents: Math.round(Number(price) * 100),
      });
      setShowForm(false);
      setName('');
      setStartsAt('');
      setLocation('');
      setCapacity('');
      setPrice('');
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 400
          ? 'Dados inválidos: a data precisa ser futura, a lotação ≥ 1 e o preço > 0.'
          : 'Erro ao criar evento.',
      );
    }
  }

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
        <h1>Área do organizador</h1>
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

      <button type="button" onClick={() => setShowForm((v) => !v)}>
        {showForm ? 'Cancelar' : '+ Novo evento'}
      </button>

      {showForm && (
        <form className="form" onSubmit={onCreate}>
          <label>
            Nome
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            Data e hora de início
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
            />
          </label>
          <label>
            Local
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              required
            />
          </label>
          <label>
            Lotação
            <input
              type="number"
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
          </label>
          <label>
            Preço (R$)
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button type="submit">Criar (rascunho)</button>
        </form>
      )}

      <h2>Meus eventos</h2>
      {events.length === 0 && <p>Você ainda não tem eventos.</p>}
      <ul className="event-list">
        {events.map((ev) => (
          <li key={ev.id} className="event-card">
            <h3>{ev.name}</h3>
            <p>
              {formatDate(ev.startsAt)} · {ev.location}
            </p>
            <p>
              {formatPrice(ev.priceCents)} · lotação {ev.capacity} ·{' '}
              <StatusLabel status={ev.status} />
            </p>
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/manage/${ev.id}`);
              }}
            >
              Abrir gestão
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
