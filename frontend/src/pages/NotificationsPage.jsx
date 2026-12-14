import React, { useEffect, useState } from 'react';
import { useToast } from '../components/Toast';

export default function NotificationsPage({ api }) {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api('/api/notifications')
      .then((data) => {
        if (!cancelled) setItems(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) toast(err.message, true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, toast]);

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Campus updates</span>
          <h1 className="title">Notifications</h1>
          <p className="subtitle">Recent attendance and system updates.</p>
        </div>
      </div>

      <section className="panel">
        {loading ? (
          <div className="empty">Loading notifications…</div>
        ) : items.length ? (
          items.map((item, idx) => (
            <article key={item.id || idx} className="notification-item">
              <strong>{item.title}</strong>
              <p>{item.message}</p>
              <small>{item.time}</small>
            </article>
          ))
        ) : (
          <div className="empty">You are all caught up. No notifications.</div>
        )}
      </section>
    </>
  );
}
