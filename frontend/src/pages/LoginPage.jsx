import React, { useState } from 'react';
import { LogIn } from 'lucide-react';
import { useToast } from '../components/Toast';

export default function LoginPage({ api, onLoginSuccess }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      onLoginSuccess(data.token, data.user);
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page">
      <div className="login-art">
        <div className="brand">
          <span className="brand-mark">CA</span>
          <span>
            <strong>GP Valsad</strong>
            <small>SMART ACADEMIC OPERATIONS</small>
          </span>
        </div>
        <div className="login-copy">
          <span className="eyebrow">One campus. One clear view.</span>
          <h1>Attendance that keeps every student in view.</h1>
          <p>
            Make classroom presence visible, actionable, and beautifully simple
            for your whole institute.
          </p>
        </div>
        <div className="login-foot">
          © 2026 GP Valsad <span>Secure access · Built for education</span>
        </div>
      </div>

      <section className="login-form">
        <div className="login-form-inner">
          <div className="mobile-brand brand">
            <span className="brand-mark">CA</span>
            <strong>GP Valsad</strong>
          </div>
          <span className="eyebrow">Welcome back</span>
          <h2>Sign in to your workspace</h2>
          <p className="muted">Use your institute account to continue.</p>

          <form id="login-form" onSubmit={handleSubmit}>
            <div className="form-field">
              <label htmlFor="login-email">Email address</label>
              <input
                id="login-email"
                className="input"
                name="email"
                type="email"
                placeholder="you@campus.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                className="input"
                name="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div className="login-options">
              <label className="remember-check">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />{' '}
                Remember me
              </label>
              <a
                href="#forgot"
                onClick={(e) => {
                  e.preventDefault();
                  toast(
                    'Password reset is unavailable in this demo workspace.',
                    true
                  );
                }}
              >
                Forgot password?
              </a>
            </div>

            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={submitting}
            >
              {submitting ? 'Signing in...' : 'Sign in'} <LogIn size={18} />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
