-- College Resource Hub: Supabase (PostgreSQL) schema
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists users (
  id            bigint generated always as identity primary key,
  name          text        not null,
  college_id    text        not null unique,
  email         text        not null unique,
  branch        text        not null,
  password_hash text        not null,
  role          text        not null default 'student' check (role in ('student', 'admin')),
  created_at    timestamptz not null default now()
);

create table if not exists papers (
  id             bigint generated always as identity primary key,
  title          text        not null,
  branch         text        not null,
  year_of_study  integer     not null,
  semester       text        not null,
  subject        text        not null,
  exam_type      text        not null,
  exam_year      text        not null,
  file_name      text        not null,
  file_path      text        not null,
  file_size      integer     not null default 0,
  uploaded_by    bigint      references users(id) on delete set null,
  uploader_name  text        not null,
  download_count integer     not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists idx_papers_filters on papers (branch, semester, subject, exam_type, exam_year);

create table if not exists ratings (
  id         bigint generated always as identity primary key,
  paper_id   bigint      not null references papers(id) on delete cascade,
  user_id    bigint      not null references users(id) on delete cascade,
  user_name  text        not null,
  rating     integer     not null check (rating between 1 and 5),
  comment    text,
  created_at timestamptz not null default now(),
  unique (paper_id, user_id)
);

-- Download credits: one row per paper download (used for the 7-per-day limit).
create table if not exists download_log (
  id         bigint generated always as identity primary key,
  identity   text        not null,          -- 'user:<id>' or 'ip:<address>'
  paper_id   bigint      references papers(id) on delete cascade,
  day        date        not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_download_log_identity on download_log (identity, created_at);

-- Attendance: subjects per student, and one row per lecture marked.
create table if not exists attendance_subjects (
  id          bigint generated always as identity primary key,
  user_id     bigint      not null references users(id) on delete cascade,
  name        text        not null,
  base_att    integer     not null default 0 check (base_att >= 0),
  base_total  integer     not null default 0 check (base_total >= 0),
  created_at  timestamptz not null default now(),
  check (base_att <= base_total)
);
create unique index if not exists uq_attendance_subject_name on attendance_subjects (user_id, lower(name));

create table if not exists attendance_entries (
  id          bigint generated always as identity primary key,
  subject_id  bigint      not null references attendance_subjects(id) on delete cascade,
  status      text        not null check (status in ('present', 'absent')),
  created_at  timestamptz not null default now()
);
create index if not exists idx_attendance_entries_subject on attendance_entries (subject_id, created_at);

-- Student's college name (entered at registration)
alter table users add column if not exists college_name text not null default '';
