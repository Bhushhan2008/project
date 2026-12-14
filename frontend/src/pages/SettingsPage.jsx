import React, { useState } from 'react';
import {
  clearStoredPreferences,
  getStoredPreferences,
  setStoredPreferences
} from '../api';
import { useToast } from '../components/Toast';

export default function SettingsPage() {
  const toast = useToast();
  const initial = getStoredPreferences();
  const [attendanceAlerts, setAttendanceAlerts] = useState(
    initial.attendanceAlerts !== false
  );
  const [weeklySummary, setWeeklySummary] = useState(
    initial.weeklySummary !== false
  );

  const handleSave = (e) => {
    e.preventDefault();
    setStoredPreferences({ attendanceAlerts, weeklySummary });
    toast('Preferences saved');
  };

  const handleReset = () => {
    clearStoredPreferences();
    setAttendanceAlerts(true);
    setWeeklySummary(true);
    toast('Preferences reset');
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Account preferences</span>
          <h1 className="title">Settings</h1>
          <p className="subtitle">
            Manage this browser’s notification preferences.
          </p>
        </div>
      </div>

      <section className="panel settings-panel">
        <form onSubmit={handleSave}>
          <label className="setting-row">
            <span>
              <strong>Attendance alerts</strong>
              <small className="muted">
                Show important attendance notifications.
              </small>
            </span>
            <input
              type="checkbox"
              checked={attendanceAlerts}
              onChange={(e) => setAttendanceAlerts(e.target.checked)}
            />
          </label>

          <label className="setting-row">
            <span>
              <strong>Weekly summary</strong>
              <small className="muted">
                Include weekly attendance summaries in notifications.
              </small>
            </span>
            <input
              type="checkbox"
              checked={weeklySummary}
              onChange={(e) => setWeeklySummary(e.target.checked)}
            />
          </label>

          <div className="modal-actions">
            <button
              className="btn btn-light"
              type="button"
              onClick={handleReset}
            >
              Reset defaults
            </button>
            <button className="btn btn-primary" type="submit">
              Save preferences
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
