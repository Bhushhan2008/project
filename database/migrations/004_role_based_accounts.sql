CREATE TABLE IF NOT EXISTS roles (
  id TINYINT UNSIGNED PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(40) NOT NULL UNIQUE
);

INSERT IGNORE INTO roles (id, code, name) VALUES
  (1, 'admin', 'Admin'),
  (2, 'faculty', 'Faculty'),
  (3, 'student', 'Student');

SET @has_role_id = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'role_id'
);
SET @ddl = IF(@has_role_id = 0,
  'ALTER TABLE users ADD COLUMN role_id TINYINT UNSIGNED NULL AFTER role',
  'SELECT 1');
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @has_password_flag = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'must_change_password'
);
SET @ddl = IF(@has_password_flag = 0,
  'ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE AFTER role_id',
  'SELECT 1');
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

UPDATE users u JOIN roles r ON r.code = u.role SET u.role_id = r.id WHERE u.role_id IS NULL;
ALTER TABLE users MODIFY COLUMN role_id TINYINT UNSIGNED NOT NULL;

SET @has_role_fk = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE() AND table_name = 'users' AND constraint_name = 'fk_users_role'
);
SET @ddl = IF(@has_role_fk = 0,
  'ALTER TABLE users ADD CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)',
  'SELECT 1');
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

CREATE TABLE IF NOT EXISTS admins (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL UNIQUE,
  title VARCHAR(120),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_admins_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT IGNORE INTO admins (user_id)
  SELECT id FROM users WHERE role = 'admin';
