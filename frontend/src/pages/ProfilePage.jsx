import React from 'react';
import { initials } from '../api';

export default function ProfilePage({ user }) {
  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Account</span>
          <h1 className="title">My profile</h1>
          <p className="subtitle">
            View your account information and access role.
          </p>
        </div>
      </div>

      <section className="panel" style={{ maxWidth: 700 }}>
        <div className="student-cell" style={{ marginBottom: 24 }}>
          <span
            className="avatar"
            style={{ width: 64, height: 64, fontSize: 20 }}
          >
            {initials(user?.name)}
          </span>
          <div className="student-meta">
            <h2 style={{ margin: 0, fontFamily: 'Manrope' }}>{user?.name}</h2>
            <small className="muted">{user?.email}</small>
          </div>
        </div>

        <div className="form-grid">
          <div className="form-field">
            <label>Full name</label>
            <input className="input" value={user?.name || ''} readOnly />
          </div>
          <div className="form-field">
            <label>Role</label>
            <input className="input" value={user?.role || ''} readOnly />
          </div>
          <div className="form-field full">
            <label>Email address</label>
            <input className="input" value={user?.email || ''} readOnly />
          </div>
        </div>
      </section>
    </>
  );
}
