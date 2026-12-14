ALTER TABLE classes
  ADD UNIQUE KEY uq_class_assignment (name, semester, division, department_id, subject_id);
