ALTER TABLE faculty
  ADD COLUMN mobile VARCHAR(30) NULL,
  ADD COLUMN status ENUM('Active','Inactive') DEFAULT 'Active';
