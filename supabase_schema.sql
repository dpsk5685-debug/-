-- 프로젝트 관리 앱용 기본 데이터베이스 구조
-- Supabase Dashboard > SQL Editor에 이 파일 전체를 붙여 넣고 Run을 누르세요.

-- 1. 프로젝트 표
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

-- 2. 할 일 표
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  assignee text not null,
  due_date date not null,
  status text not null default 'todo'
    check (status in ('todo', 'in-progress', 'done')),
  created_at timestamptz not null default now()
);

-- 프로젝트별 할 일을 빠르게 찾기 위한 인덱스
create index if not exists tasks_project_id_idx on public.tasks(project_id);
create index if not exists tasks_due_date_idx on public.tasks(due_date);

-- 공개 키로 접근할 때 데이터가 무분별하게 노출되지 않도록 보안 기능을 켭니다.
-- 로그인 사용자별 정책은 앱에 인증 기능을 추가할 때 설정합니다.
alter table public.projects enable row level security;
alter table public.tasks enable row level security;

-- 현재 앱은 로그인 기능이 없는 단순한 프로토타입이므로 공개 CRUD 정책을 사용합니다.
-- 실제 서비스에서는 anon 정책을 제거하고 authenticated + 사용자 ID 정책으로 바꾸세요.
drop policy if exists "public can read projects" on public.projects;
drop policy if exists "public can insert projects" on public.projects;
drop policy if exists "public can update projects" on public.projects;
drop policy if exists "public can delete projects" on public.projects;
create policy "public can read projects" on public.projects for select to anon, authenticated using (true);
create policy "public can insert projects" on public.projects for insert to anon, authenticated with check (true);
create policy "public can update projects" on public.projects for update to anon, authenticated using (true) with check (true);
create policy "public can delete projects" on public.projects for delete to anon, authenticated using (true);

drop policy if exists "public can read tasks" on public.tasks;
drop policy if exists "public can insert tasks" on public.tasks;
drop policy if exists "public can update tasks" on public.tasks;
drop policy if exists "public can delete tasks" on public.tasks;
create policy "public can read tasks" on public.tasks for select to anon, authenticated using (true);
create policy "public can insert tasks" on public.tasks for insert to anon, authenticated with check (true);
create policy "public can update tasks" on public.tasks for update to anon, authenticated using (true) with check (true);
create policy "public can delete tasks" on public.tasks for delete to anon, authenticated using (true);

-- 초보자용 테스트 데이터가 필요할 때만 아래 예시를 사용하세요.
-- insert into public.projects (name, description)
-- values ('웹사이트 만들기', '프로젝트 관리 앱 제작');

-- 표와 관계 확인용 조회 예시
-- select
--   p.name as project_name,
--   t.name as task_name,
--   t.assignee,
--   t.due_date,
--   t.status
-- from public.projects p
-- left join public.tasks t on t.project_id = p.id
-- order by p.created_at desc, t.due_date asc;
