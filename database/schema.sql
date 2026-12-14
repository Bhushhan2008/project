CREATE TABLE departments (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL UNIQUE,
  code VARCHAR(20) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO departments (name, code) VALUES
  ('Computer Science', 'CSE'),
  ('Information Technology', 'IT');

CREATE TABLE roles (
  id TINYINT UNSIGNED PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(40) NOT NULL UNIQUE
);
INSERT IGNORE INTO roles (id, code, name) VALUES
  (1, 'admin', 'Admin'),
  (2, 'faculty', 'Faculty'),
  (3, 'student', 'Student');

CREATE TABLE users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(140) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','faculty','student') NOT NULL,
  role_id TINYINT UNSIGNED NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  avatar_url VARCHAR(500),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(id)
);
CREATE TABLE admins (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL UNIQUE,
  title VARCHAR(120),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE students (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT UNIQUE,
  student_id VARCHAR(40) NOT NULL UNIQUE,
  enrollment_no VARCHAR(60) NOT NULL UNIQUE,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(160) NOT NULL,
  mobile VARCHAR(30),
  gender VARCHAR(30),
  date_of_birth DATE,
  department_id INT NOT NULL,
  semester TINYINT NOT NULL,
  division VARCHAR(10) NOT NULL,
  profile_photo VARCHAR(500),
  status ENUM('Active','Inactive','Graduated') DEFAULT 'Active',
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (department_id) REFERENCES departments(id),
  INDEX idx_students_department (department_id)
);
CREATE TABLE faculty (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL UNIQUE,
  employee_id VARCHAR(40) NOT NULL UNIQUE,
  department_id INT NOT NULL,
  mobile VARCHAR(30),
  status ENUM('Active','Inactive') DEFAULT 'Active',
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (department_id) REFERENCES departments(id)
);
CREATE TABLE subjects (
  id INT PRIMARY KEY AUTO_INCREMENT,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  department_id INT NOT NULL,
  semester TINYINT NOT NULL,
  credits TINYINT DEFAULT 3,
  faculty_id INT,
  FOREIGN KEY (department_id) REFERENCES departments(id),
  FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE SET NULL
);
CREATE TABLE classes (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  semester TINYINT NOT NULL,
  division VARCHAR(10) NOT NULL,
  department_id INT NOT NULL,
  faculty_id INT,
  subject_id INT,
  FOREIGN KEY (department_id) REFERENCES departments(id),
  FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE SET NULL,
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
  UNIQUE KEY uq_class_assignment (name, semester, division, department_id, subject_id)
);
CREATE TABLE face_data (
  id INT PRIMARY KEY AUTO_INCREMENT,
  student_id INT NOT NULL,
  descriptor_json JSON NOT NULL,
  sample_count TINYINT DEFAULT 1,
  registered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE KEY uq_face_student (student_id)
);
CREATE TABLE attendance (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  student_id INT NOT NULL,
  subject_id INT NOT NULL,
  faculty_id INT,
  class_id INT NOT NULL,
  attendance_date DATE NOT NULL,
  attendance_time TIME NOT NULL,
  status ENUM('Present','Absent') NOT NULL,
  attendance_method ENUM('Face Recognition','Manual') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES students(id),
  FOREIGN KEY (subject_id) REFERENCES subjects(id),
  FOREIGN KEY (faculty_id) REFERENCES faculty(id) ON DELETE SET NULL,
  FOREIGN KEY (class_id) REFERENCES classes(id),
  UNIQUE KEY uq_attendance_session (student_id, subject_id, class_id, attendance_date)
);
CREATE TABLE notifications (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(30) DEFAULT 'info',
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
