ALTER TABLE subjects
  ADD COLUMN faculty_id INT NULL,
  ADD CONSTRAINT fk_subjects_faculty
    FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE SET NULL;
