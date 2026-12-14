import React, { useState } from 'react';
import { useToast } from '../components/Toast';

export default function PasswordChangePage({ api, onUpdated, onLogout }) {
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast('New passwords do not match.', true);
      return;
    }
    setSubmitting(true);
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword
        })
      });
      toast('Password updated successfully');
      onUpdated();
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page">
      <section className="login-form" style={{ gridColumn: '1 / -1' }}>
        <div className="login-form-inner">
          <span className="eyebrow">Account security</span>
          <h2>Change your temporary password</h2>
          <p className="muted">
            Set a new password before continuing to your dashboard.
          </p>

          <form onSubmit={handleSubmit}>
            <div className="form-field">
              <label htmlFor="cp-current">Temporary password</label>
              <input
                id="cp-current"
                className="input"
                type="password"
                name="current_password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="cp-new">New password</label>
              <input
                id="cp-new"
                className="input"
                type="password"
                name="new_password"
                minLength={12}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="cp-confirm">Confirm new password</label>
              <input
                id="cp-confirm"
                className="input"
                type="password"
                name="confirm_password"
                minLength={12}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={submitting}
            >
              {submitting ? 'Updating...' : 'Update password'}
            </button>
            <button
              className="btn btn-light btn-block"
              type="button"
              onClick={onLogout}
            >
              Sign out
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
