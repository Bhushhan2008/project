import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChartNoAxesCombined,
  Check,
  Clock
} from 'lucide-react';
import StatCard from '../components/StatCard';
import { useToast } from '../components/Toast';

export default function AnalyticsPage({ api }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadAnalysis = async () => {
    setLoading(true);
    try {
      const result = await api('/api/analysis');
      setData(result);
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalysis();
  }, []);

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">GP Valsad · Live analytics</span>
          <h1 className="title">Attendance analysis</h1>
          <p className="subtitle">
            Charts and indicators are calculated from attendance records.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-light"
          disabled={loading}
          onClick={loadAnalysis}
        >
          <Clock size={18} /> Refresh analysis
        </button>
      </div>

      {loading || !data ? (
        <section className="panel">
          <div className="empty">Loading analytics…</div>
        </section>
      ) : (
        <>
          <section className="stats">
            <StatCard
              label="Overall attendance"
              value={`${data.overall.percentage}%`}
              trend="Calculated live"
              icon={ChartNoAxesCombined}
            />
            <StatCard
              label="Present"
              value={data.presentVsAbsent.present}
              trend="All courses"
              icon={Check}
            />
            <StatCard
              label="Absent"
              value={data.presentVsAbsent.absent}
              trend="All courses"
              icon={AlertTriangle}
            />
            <StatCard
              label="Below 75%"
              value={data.belowThreshold.length}
              trend="Students needing support"
              icon={AlertTriangle}
            />
          </section>

          <div className="grid-2">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">Course-wise attendance</div>
              </div>
              {data.courses.length ? (
                data.courses.map((c) => (
                  <div key={c.name} className="subject-row">
                    <span>{c.name}</span>
                    <div className="progress">
                      <span style={{ width: `${c.percentage}%` }} />
                    </div>
                    <strong>{c.percentage}%</strong>
                  </div>
                ))
              ) : (
                <div className="empty">No course records yet.</div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">Faculty-wise attendance</div>
              </div>
              {data.faculty.length ? (
                data.faculty.map((f) => (
                  <div key={f.name} className="subject-row">
                    <span>{f.name}</span>
                    <div className="progress">
                      <span style={{ width: `${f.percentage}%` }} />
                    </div>
                    <strong>{f.percentage}%</strong>
                  </div>
                ))
              ) : (
                <div className="empty">No faculty records yet.</div>
              )}
            </section>
          </div>

          <div className="grid-2">
            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">Daily attendance trend</div>
              </div>
              {data.daily.length ? (
                <div className="chart">
                  {data.daily.map((d) => (
                    <div key={d.date} className="bar-wrap">
                      <div
                        className="bar emphasis"
                        style={{
                          height: `${Math.max(18, d.percentage * 1.6)}px`
                        }}
                      />
                      <span className="bar-label">{d.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty">No daily data yet.</div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">Highest attendance</div>
              </div>
              {data.highest.length ? (
                data.highest.map((s) => (
                  <div key={s.full_name} className="subject-row">
                    <span>{s.full_name}</span>
                    <span>
                      {s.present}/{s.totalClasses}
                    </span>
                    <strong>{s.percentage}%</strong>
                  </div>
                ))
              ) : (
                <div className="empty">No student attendance yet.</div>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
