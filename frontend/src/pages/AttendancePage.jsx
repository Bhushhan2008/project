import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check } from 'lucide-react';
import { initials } from '../api';
import { useToast } from '../components/Toast';

export default function AttendancePage({
  students,
  subjects,
  classes,
  onRefreshAttendance,
  api
}) {
  const toast = useToast();
  const [mode, setMode] = useState('face'); // 'face' | 'manual'

  // Face recognition state
  const [subject, setSubject] = useState(subjects[0]?.name || '');
  const [className, setClassName] = useState(classes[0]?.name || '');
  const [cameraActive, setCameraActive] = useState(false);
  const [faceMessage, setFaceMessage] = useState(
    'Camera access is required for face recognition.'
  );
  const [recognized, setRecognized] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  // Manual attendance state
  const [manualSubject, setManualSubject] = useState(subjects[0]?.name || '');
  const [manualClassId, setManualClassId] = useState('');
  const [statuses, setStatuses] = useState({});
  const [savingManual, setSavingManual] = useState(false);

  useEffect(() => {
    if (!subject && subjects.length) setSubject(subjects[0].name);
    if (!manualSubject && subjects.length) setManualSubject(subjects[0].name);
  }, [subjects, subject, manualSubject]);

  useEffect(() => {
    if (!className && classes.length) setClassName(classes[0].name);
  }, [classes, className]);

  const matchingClasses = classes.filter((c) => c.subject === manualSubject);

  useEffect(() => {
    if (matchingClasses.length) {
      setManualClassId(String(matchingClasses[0].id));
    } else {
      setManualClassId('');
    }
  }, [manualSubject, classes.length]);

  useEffect(() => {
    const initial = {};
    students.forEach((s) => {
      initial[s.id] = 'Present';
    });
    setStatuses(initial);
  }, [students]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startFaceRecognition = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
      setFaceMessage('Camera active. Checking registered face...');

      setTimeout(async () => {
        try {
          const found = await api('/api/face/recognize', {
            method: 'POST',
            body: '{}'
          });
          const record = await api('/api/attendance', {
            method: 'POST',
            body: JSON.stringify({
              student_id: found.student.id,
              subject,
              class_name: className,
              method: 'Face Recognition'
            })
          });
          setRecognized({
            student: found.student,
            date: record.date,
            time: record.time
          });
          setFaceMessage('Face recognized and attendance saved to database.');
          toast('Attendance Marked Successfully');
          if (onRefreshAttendance) await onRefreshAttendance();
        } catch (err) {
          setFaceMessage(
            err.message.includes('already')
              ? err.message
              : 'Face Not Recognized'
          );
          toast(err.message, true);
        }
      }, 1200);
    } catch {
      setFaceMessage('Camera permission denied. Use Manual Attendance.');
      toast('Camera permission denied', true);
    }
  };

  const setAllStatus = (nextStatus) => {
    const updated = {};
    students.forEach((s) => {
      updated[s.id] = nextStatus;
    });
    setStatuses(updated);
  };

  const saveManualAttendance = async () => {
    setSavingManual(true);
    try {
      const selectedClass = matchingClasses.find(
        (c) => String(c.id) === String(manualClassId)
      );
      const records = students.map((s) => ({
        student_id: s.id,
        status: statuses[s.id] || 'Present'
      }));
      const saved = await api('/api/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          records,
          subject: manualSubject,
          class_name: selectedClass?.name,
          class_id: manualClassId
        })
      });
      toast(`${saved.saved} attendance records saved`);
      if (onRefreshAttendance) await onRefreshAttendance();
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSavingManual(false);
    }
  };

  if (mode === 'manual') {
    const todayLabel = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric'
    });

    return (
      <>
        <div className="welcome">
          <div>
            <span className="eyebrow">Manual fallback</span>
            <h1 className="title">Manual attendance</h1>
            <p className="subtitle">
              Mark the roster when face recognition is unavailable.
            </p>
          </div>
          <div className="page-actions">
            <select
              className="select"
              id="manual-class"
              value={manualClassId}
              onChange={(e) => setManualClassId(e.target.value)}
            >
              {matchingClasses.length ? (
                matchingClasses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · Division {item.division} · Semester{' '}
                    {item.semester}
                  </option>
                ))
              ) : (
                <option value="">No class assigned to this course</option>
              )}
            </select>

            <select
              className="select"
              id="manual-subject"
              value={manualSubject}
              onChange={(e) => setManualSubject(e.target.value)}
            >
              {subjects.map((s) => (
                <option key={s.id || s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-light"
              onClick={() => setMode('face')}
            >
              <Camera size={18} /> Face Recognition
            </button>
          </div>
        </div>

        <section className="panel table-panel">
          <div className="table-head">
            <div>
              <div className="panel-title">{todayLabel}</div>
              <span className="muted">
                {students.length} students enrolled · existing records will be
                updated
              </span>
            </div>
            <div className="page-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setAllStatus('Present')}
              >
                Mark all present
              </button>
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setAllStatus('Absent')}
              >
                Mark all absent
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingManual}
                onClick={saveManualAttendance}
              >
                {savingManual ? 'Saving...' : 'Save attendance'}
              </button>
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Attendance status</th>
                  <th>Method</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="student-cell">
                        <span className="student-avatar">
                          {initials(s.full_name)}
                        </span>
                        {s.full_name}
                      </div>
                    </td>
                    <td>{s.student_id}</td>
                    <td>
                      <select
                        className="select status-select"
                        value={statuses[s.id] || 'Present'}
                        onChange={(e) =>
                          setStatuses((prev) => ({
                            ...prev,
                            [s.id]: e.target.value
                          }))
                        }
                      >
                        <option value="Present">Present</option>
                        <option value="Absent">Absent</option>
                      </select>
                    </td>
                    <td>
                      <span className="pill neutral">Manual</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">GP Valsad · New record</span>
          <h1 className="title">Face recognition attendance</h1>
          <p className="subtitle">
            Select course and class, then identify one registered student.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-light"
          onClick={() => setMode('manual')}
        >
          <Check size={18} /> Manual Attendance
        </button>
      </div>

      <section className="grid-2">
        <div className="panel">
          <div className="form-grid" style={{ marginBottom: 16 }}>
            <div className="form-field">
              <label htmlFor="new-subject">Course / subject</label>
              <select
                className="select"
                id="new-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              >
                {subjects.map((s) => (
                  <option key={s.id || s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="new-class">Class / division</label>
              <select
                className="select"
                id="new-class"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
              >
                {classes.map((c) => (
                  <option key={c.id || c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={`camera${cameraActive ? ' active' : ''}`}>
            <div className="camera-placeholder">
              <Camera size={44} />
              <div>Camera is off</div>
              <small>Click New Record to start camera</small>
            </div>
            <video ref={videoRef} autoPlay muted playsInline />
          </div>

          <div className="notice">{faceMessage}</div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={startFaceRecognition}
          >
            <Camera size={18} /> New Record
          </button>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="panel-title">Recognition result</div>
          </div>
          {recognized ? (
            <div>
              <div className="student-cell">
                <span className="avatar">
                  {initials(recognized.student.full_name)}
                </span>
                <div className="student-meta">
                  <strong>{recognized.student.full_name}</strong>
                  <small className="muted">
                    {recognized.student.student_id}
                  </small>
                </div>
              </div>
              <div className="notice">
                Attendance Marked Successfully
                <br />
                {recognized.date} · {recognized.time}
              </div>
            </div>
          ) : (
            <div className="empty">No student recognized yet.</div>
          )}
        </div>
      </section>
    </>
  );
}
