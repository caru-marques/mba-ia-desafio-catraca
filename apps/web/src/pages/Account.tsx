import { FormEvent, useState } from 'react';
import { ApiError, post } from '../api';
import { navigate } from '../router';
import { useSession } from '../session';

export function Account() {
  const { refresh } = useSession();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (mode === 'signup') {
        await post('/auth/signup', { name, email, password });
        // F1: signup não abre sessão — entra em seguida para estabelecer o cookie.
        await post('/auth/login', { email, password });
      } else {
        await post('/auth/login', { email, password });
      }
      await refresh();
      navigate('/me/tickets');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Este e-mail já está em uso.');
      } else if (err instanceof ApiError && err.status === 401) {
        setError('Credenciais inválidas.');
      } else {
        setError('Erro ao salvar os dados.');
      }
    }
  }

  return (
    <main className="shell narrow">
      <header className="topbar">
        <h1>Participante</h1>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
        >
          ← Vitrine
        </a>
      </header>

      <p>Crie uma conta ou entre para comprar ingressos.</p>

      <div className="tabs">
        <button
          type="button"
          className={mode === 'signup' ? 'active' : ''}
          onClick={() => {
            setMode('signup');
            setError('');
          }}
        >
          Criar conta
        </button>
        <button
          type="button"
          className={mode === 'login' ? 'active' : ''}
          onClick={() => {
            setMode('login');
            setError('');
          }}
        >
          Entrar
        </button>
      </div>

      <form className="form" onSubmit={onSubmit}>
        {mode === 'signup' && (
          <label>
            Nome
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
        )}
        <label>
          E-mail
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Senha (mín. 6 caracteres)
          <input
            type="password"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit">{mode === 'signup' ? 'Criar conta' : 'Entrar'}</button>
      </form>
    </main>
  );
}
