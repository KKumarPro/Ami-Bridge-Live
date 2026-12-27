"use strict";

// The tables as they were before src/migrations, copied from the live schema
const SCHEMA = `
  CREATE TABLE users (id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL, email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL, role VARCHAR(50) NOT NULL CHECK (role IN ('student','mentor','admin')),
    created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE companies (company_id SERIAL PRIMARY KEY, company_name VARCHAR(255) NOT NULL UNIQUE, description TEXT,
    icon_class VARCHAR(100), bg_color VARCHAR(50), text_color VARCHAR(50), created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE interview_questions (question_id SERIAL PRIMARY KEY, company_id INT REFERENCES companies ON DELETE CASCADE,
    question_text TEXT NOT NULL, option_a VARCHAR(255) NOT NULL, option_b VARCHAR(255) NOT NULL,
    option_c VARCHAR(255) NOT NULL, option_d VARCHAR(255) NOT NULL,
    correct_answer VARCHAR(1) NOT NULL CHECK (correct_answer IN ('0','1','2','3')), created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE student_attempts (attempt_id SERIAL PRIMARY KEY, student_id INT REFERENCES users ON DELETE CASCADE,
    company_id INT REFERENCES companies ON DELETE CASCADE, total_score INT NOT NULL, max_score INT NOT NULL,
    attempt_date TIMESTAMP DEFAULT NOW());
  CREATE TABLE mentor_feedback (feedback_id SERIAL PRIMARY KEY, mentor_id INT REFERENCES users ON DELETE CASCADE,
    student_id INT REFERENCES users ON DELETE CASCADE, feedback_type VARCHAR(100) NOT NULL, feedback_text TEXT NOT NULL,
    feedback_date TIMESTAMP DEFAULT NOW());
  CREATE TABLE mentor_assignments (assignment_id SERIAL PRIMARY KEY, mentor_id INT REFERENCES users ON DELETE CASCADE,
    student_id INT REFERENCES users ON DELETE CASCADE, assigned_date TIMESTAMP DEFAULT NOW(), UNIQUE (mentor_id, student_id));
  CREATE TABLE resumes (resume_id SERIAL PRIMARY KEY, student_id INT REFERENCES users ON DELETE CASCADE,
    resume_name VARCHAR(255) NOT NULL, file_path TEXT NOT NULL, status VARCHAR(50), upload_date TIMESTAMP DEFAULT NOW());`;

module.exports = { SCHEMA };
