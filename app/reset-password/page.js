'use client';
import { INPUT_LIMITS } from '../../lib/input-limits';
import { useState, useEffect, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

function ResetPasswordForm() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tokenError, setTokenError] = useState(false);
  const router = useRouter();
  const [token, setToken] = useState('');

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
    setToken(value);
    setTokenError(!value);
    if (value) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) { setError('Las contraseñas no coinciden'); return; }
    if (password.length < 8) { setError('Mínimo 8 caracteres'); return; }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, confirmPassword: confirm }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Error al restablecer');
      setSuccess(true);
      setTimeout(() => router.push('/sign-in'), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-bg" />
      <div className="login-container" style={{ maxWidth: '420px' }}>
        <div className="auth-card">
          <Link href="/"><img src="/vflogo.png" alt="CFanalisis" className="auth-logo" style={{ cursor: 'pointer' }} /></Link>
          <h1 className="auth-title">Nueva contraseña</h1>
          <p className="auth-subtitle">Elige una contraseña segura para tu cuenta.</p>

          {success ? (
            <p style={{ color: '#ffffff', textAlign: 'center', marginTop: '1rem' }}>
              ✓ Contraseña actualizada. Redirigiendo...
            </p>
          ) : tokenError ? (
            <div style={{ textAlign: 'center', marginTop: '1rem' }}>
              <p className="auth-error">Enlace inválido o expirado.</p>
              <Link href="/forgot-password" className="auth-link">Solicitar un nuevo enlace</Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="auth-form">
              <div className="auth-field">
                <label>Nueva contraseña</label>
                <input
                  maxLength={INPUT_LIMITS.newPassword}
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  required
                  autoFocus
                  autoComplete="new-password"
                />
              </div>
              <div className="auth-field">
                <label>Confirmar contraseña</label>
                <input
                  maxLength={INPUT_LIMITS.newPassword}
                  type="password"
                  value={confirm}
                  onChange={e => setConfirm(e.target.value)}
                  placeholder="Repite la contraseña"
                  required
                  autoComplete="new-password"
                />
              </div>
              {error && <p className="auth-error">{error}</p>}
              <button type="submit" className="auth-btn" disabled={loading}>
                {loading ? 'Guardando...' : 'Guardar contraseña'}
              </button>
            </form>
          )}

          <p className="auth-footer-text" style={{ marginTop: '12px' }}>
            <Link href="/sign-in" className="auth-link">Volver al inicio de sesión</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={
      <div className="login-page">
        <div className="login-bg" />
        <div className="login-container" style={{ maxWidth: '420px' }}>
          <div className="auth-card">
            <p style={{ color: '#64748b', textAlign: 'center' }}>Cargando...</p>
          </div>
        </div>
      </div>
    }>
      <ResetPasswordForm />
    </Suspense>
  );
}
