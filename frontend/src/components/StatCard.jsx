import React from 'react';

export default function StatCard({ label, value, trend, icon: Icon }) {
  const isDown = typeof trend === 'string' && trend.startsWith('-');
  return (
    <article className="stat">
      <div className="stat-head">
        <span>{label}</span>
        <span className="stat-icon">{Icon ? <Icon size={18} /> : null}</span>
      </div>
      <div className="stat-value">{value}</div>
      {trend ? <span className={`trend${isDown ? ' down' : ''}`}>{trend}</span> : null}
    </article>
  );
}
