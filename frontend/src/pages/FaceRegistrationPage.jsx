import React, { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { useToast } from '../components/Toast';

export default function FaceRegistrationPage({
  students,
  onRefreshStudents,
  api
}) {
  const toast = useToast();
  const [studentId, setStudentId] = useState(
    students[0]?.id ? String(students[0].id) : ''
  );
  const [sampleCount, setSampleCount] = useState('3');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!studentId && students.length) {
      setStudentId(String(students[0].id));
    }
  }, [students, studentId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api('/api/face/register', {
        method: 'POST',
        body: JSON.stringify({
          student_id: studentId,
          sample_count: sampleCount
        })
      });
      await onRefreshStudents();
      toast('Face profile registered successfully');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Classroom operations</span>
          <h1 className="title">Face registration</h1>
          <p className="subtitle">
            Register a student profile for the existing attendance recognition
            workflow.
          </p>
        </div>
      </div>

      <section className="grid-2">
        <div className="panel">
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="form-field">
              <label htmlFor="face-student">Student</label>
              <select
                className="select"
                id="face-student"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                required
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} · {s.student_id}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="face-samples">Sample count</label>
              <input
                className="input"
                id="face-samples"
                type="number"
                min={1}
                max={5}
                value={sampleCount}
                onChange={(e) => setSampleCount(e.target.value)}
                required
              />
            </div>

            <div>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={!students.length || submitting}
              >
                <Camera size={18} /> Register face
              </button>
            </div>
          </form>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="panel-title">Registration status</div>
          </div>
          {students.length ? (
            students.map((s) => (
              <div
                key={s.id}
                className="subject-row"
                style={{ gridTemplateColumns: '1fr auto' }}
              >
                <div className="student-meta">
                  <span>{s.full_name}</span>
                  <small className="muted">{s.student_id}</small>
                </div>
                <span
                  className={`pill ${s.face_registered ? 'active' : 'neutral'}`}
                >
                  {s.face_registered ? 'Registered' : 'Not registered'}
                </span>
              </div>
            ))
          ) : (
            <div className="empty">No student profiles available.</div>
          )}
        </div>
      </section>
    </>
  );
}
