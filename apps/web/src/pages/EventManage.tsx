import { FormEvent, useEffect, useState } from 'react';
import { ApiError, api, patch, post } from '../api';
import { formatDate, formatPrice, toLocalInputValue } from '../format';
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

interface Dashboard {
  confirmed: number;
  pending: number;
  checkedIn: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

export function EventManage({ eventId }: { eventId: string }) {
  const { user, loading } = useSession();
  const [event, setEvent] = useState<Event | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');
  const [checkinCode, setCheckinCode] = useState('');
  const [checkinMessage, setCheckinMessage] = useState('');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);

  async function load() {
    try {
      const res = await api<{ event: Event }>(`/organizer/events/${eventId}`);
      setEvent(res.event);
      setName(res.event.name);
      setStartsAt(toLocalInputValue(res.event.startsAt));
      setLocation(res.event.location);
      setCapacity(String(res.event.capacity));
      setPrice((res.event.priceCents / 100).toFixed(2));
      void loadDashboard();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 403
          ? 'Você não tem acesso a este evento.'
          : 'Evento não encontrado.',
      );
    }
  }

  async function loadDashboard() {
    try {
      const res = await api<{ dashboard: Dashboard }>(
        `/organizer/events/${eventId}/dashboard`,
      );
      setDashboard(res.dashboard);
    } catch {
      setDashboard(null);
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
  }, [loading, user, eventId]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const res = await patch<{ event: Event }>(`/organizer/events/${eventId}`, {
        name,
        startsAt: new Date(startsAt).toISOString(),
        location,
        capacity: Number(capacity),
        priceCents: Math.round(Number(price) * 100),
      });
      setEvent(res.event);
      setMessage('Alterações salvas.');
      void loadDashboard();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Não é possível reduzir a lotação abaixo das vagas ocupadas.');
      } else if (err instanceof ApiError && err.status === 400) {
        setError('Dados inválidos: a data precisa ser futura, a lotação ≥ 1 e o preço > 0.');
      } else {
        setError('Erro ao salvar.');
      }
    }
  }

  async function onPublish() {
    setError('');
    setMessage('');
    try {
      const res = await post<{ event: Event }>(`/organizer/events/${eventId}/publish`, {});
      setEvent(res.event);
      setMessage('Evento publicado.');
      void loadDashboard();
    } catch {
      setError('Transição inválida.');
    }
  }

  async function onCancel() {
    setError('');
    setMessage('');
    try {
      const res = await post<{ event: Event }>(`/organizer/events/${eventId}/cancel`, {});
      setEvent(res.event);
      setMessage('Evento cancelado.');
      void loadDashboard();
    } catch {
      setError('Transição inválida.');
    }
  }

  async function onCheckIn(e: FormEvent) {
    e.preventDefault();
    setError('');
    setCheckinMessage('');
    try {
      const res = await post<{ message: string }>(
        `/organizer/events/${eventId}/check-in`,
        { code: checkinCode },
      );
      setCheckinMessage(res.message);
      setCheckinCode('');
    } catch {
      setError('Erro ao validar o ingresso.');
    }
  }

  if (loading || (!event && !error)) {
    return (
      <main className="shell">
        <p>Carregando…</p>
      </main>
    );
  }

  if (!event) {
    return (
      <main className="shell">
        <p className="error">{error}</p>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate('/manage');
          }}
        >
          ← Meus eventos
        </a>
      </main>
    );
  }

  const canEdit = event.status !== 'cancelled';
  const canPublish = event.status === 'draft';
  const canCancel = event.status === 'published';

  return (
    <main className="shell">
      <header className="topbar">
        <h1>Gestão do evento</h1>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate('/manage');
          }}
        >
          ← Meus eventos
        </a>
      </header>

      <h2>
        {event.name} <StatusLabel status={event.status} />
      </h2>
      <p>
        {formatDate(event.startsAt)} · {event.location}
      </p>
      <p>
        {formatPrice(event.priceCents)} · lotação {event.capacity}
      </p>

      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}

      <section className="actions">
        {canPublish && (
          <button type="button" onClick={onPublish}>
            Publicar
          </button>
        )}
        {canCancel && (
          <button type="button" onClick={onCancel}>
            Cancelar evento
          </button>
        )}
      </section>

      <section>
        <h3>Editar</h3>
        {!canEdit ? (
          <p>Evento cancelado não pode ser editado.</p>
        ) : (
          <form className="form" onSubmit={onSave}>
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
            <button type="submit">Salvar</button>
          </form>
        )}
      </section>

      <section>
        <h3>Check-in</h3>
        {event.status === 'cancelled' ? (
          <p>Evento cancelado</p>
        ) : (
          <form className="form" onSubmit={onCheckIn}>
            <label>
              Código do ingresso
              <input
                value={checkinCode}
                onChange={(e) => setCheckinCode(e.target.value)}
                required
              />
            </label>
            <button type="submit">Validar entrada</button>
          </form>
        )}
        {checkinMessage && <p className="checkin-message">{checkinMessage}</p>}
      </section>

      <section>
        <h3>Painel</h3>
        {dashboard ? (
          <ul className="dashboard">
            <li>Confirmados: <strong>{dashboard.confirmed}</strong></li>
            <li>Pendentes: <strong>{dashboard.pending}</strong></li>
            <li>Check-ins: <strong>{dashboard.checkedIn}</strong></li>
            <li>Vagas disponíveis: <strong>{dashboard.availableSeats}</strong></li>
            <li>Receita: <strong>{formatPrice(dashboard.revenueCents)}</strong></li>
            <li>Estornados: <strong>{dashboard.refunded}</strong></li>
          </ul>
        ) : (
          <p>Carregando painel…</p>
        )}
      </section>
    </main>
  );
}
