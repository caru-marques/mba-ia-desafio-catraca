import { FormEvent, useState } from 'react';
import { ApiError, post } from '../api';
import { navigate } from '../router';
import { useSession } from '../session';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { refresh } = useSession();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await post('/auth/login', { email, password });
      await refresh();
      navigate('/manage');
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'Credenciais inválidas.'
          : 'Erro ao entrar.',
      );
    }
  }

  return (
    <main className="shell narrow">
      <header className="topbar">
        <h1>Entrar</h1>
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

      <p>Área restrita a organizadores.</p>
      <form className="form" onSubmit={onSubmit}>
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
          Senha
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit">Entrar</button>
      </form>
    </main>
  );
}
