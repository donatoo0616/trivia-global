-- Ejecutá TODO este archivo en Supabase > SQL Editor > New query.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 18),
  created_at timestamptz not null default now()
);

create or replace function public.create_profile()
returns trigger language plpgsql security definer set search_path=public as $$
declare wanted text;
begin
  wanted := coalesce(new.raw_user_meta_data->>'username', 'Jugador');
  insert into public.profiles(id,username) values(new.id,wanted)
  on conflict(id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute procedure public.create_profile();

create table if not exists public.questions (
 id uuid primary key default gen_random_uuid(),
 category text not null,
 difficulty int not null check(difficulty between 1 and 5),
 prompt text not null,
 options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=4),
 correct_index int not null check(correct_index between 0 and 3),
 active boolean not null default true
);

create table if not exists public.games (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 score int not null default 0,
 finished boolean not null default false,
 created_at timestamptz not null default now(),
 finished_at timestamptz
);

create table if not exists public.question_history (
 user_id uuid not null references auth.users(id) on delete cascade,
 question_id uuid not null references public.questions(id),
 answered_at timestamptz not null default now(),
 primary key(user_id,question_id)
);

create table if not exists public.game_answers (
 id bigint generated always as identity primary key,
 game_id uuid not null references public.games(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 question_id uuid not null references public.questions(id),
 answer_index int not null check(answer_index between 0 and 3),
 is_correct boolean not null,
 points_earned int not null default 0,
 created_at timestamptz not null default now(),
 unique(game_id,question_id)
);

alter table public.profiles enable row level security;
alter table public.questions enable row level security;
alter table public.games enable row level security;
alter table public.question_history enable row level security;
alter table public.game_answers enable row level security;

create policy "profiles public read" on public.profiles for select using(true);
create policy "questions authenticated read" on public.questions for select to authenticated using(active=true);
create policy "users read own games" on public.games for select to authenticated using(auth.uid()=user_id);
create policy "users create own games" on public.games for insert to authenticated with check(auth.uid()=user_id);
create policy "users update own games" on public.games for update to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy "users read own history" on public.question_history for select to authenticated using(auth.uid()=user_id);
create policy "users read own answers" on public.game_answers for select to authenticated using(auth.uid()=user_id);

create or replace view public.leaderboard_best as
select p.username, max(g.score)::int as best_score
from public.profiles p join public.games g on g.user_id=p.id
where g.finished=true group by p.id,p.username;

create or replace view public.leaderboard_total as
select p.username, coalesce(sum(g.score),0)::bigint as total_score
from public.profiles p left join public.games g on g.user_id=p.id and g.finished=true
group by p.id,p.username;

grant select on public.leaderboard_best, public.leaderboard_total to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant select on public.questions to authenticated;
grant select,insert,update on public.games to authenticated;
grant select on public.question_history, public.game_answers to authenticated;

-- La respuesta correcta se valida en el servidor, no en el navegador.
create or replace function public.submit_trivia_answer(p_game_id uuid,p_question_id uuid,p_answer_index int)
returns json language plpgsql security definer set search_path=public as $$
declare
  q public.questions%rowtype;
  g public.games%rowtype;
  ok boolean;
  earned int;
  newscore int;
  newstreak int;
  previous_streak int;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión.'; end if;
  if p_answer_index not between 0 and 3 then raise exception 'Respuesta inválida.'; end if;

  select * into g from public.games where id=p_game_id and user_id=auth.uid() for update;
  if not found or g.finished then raise exception 'Partida inválida o finalizada.'; end if;

  select * into q from public.questions where id=p_question_id and active=true;
  if not found then raise exception 'Pregunta inexistente.'; end if;

  if exists(select 1 from public.game_answers where game_id=p_game_id and question_id=p_question_id) then
    raise exception 'Esta pregunta ya fue respondida en esta partida.';
  end if;

  ok := (p_answer_index=q.correct_index);
  select count(*) into previous_streak from (
    select is_correct from public.game_answers where game_id=p_game_id order by id desc limit 5
  ) recent where is_correct=true;
  -- La racha se calcula sobre las últimas respuestas consecutivas.
  select count(*) into newstreak from (
    select is_correct, row_number() over(order by id desc) rn
    from public.game_answers where game_id=p_game_id
  ) x where is_correct=true and rn <= (
    select coalesce(min(rn)-1, (select count(*) from public.game_answers where game_id=p_game_id))
    from (select row_number() over(order by id desc) rn,is_correct from public.game_answers where game_id=p_game_id) z
    where is_correct=false
  );
  if ok then
    earned := 10 * q.difficulty;
    newscore := g.score + earned;
    newstreak := newstreak + 1;
  else
    earned := 0;
    newscore := g.score;
  end if;

  insert into public.game_answers(game_id,user_id,question_id,answer_index,is_correct,points_earned)
  values(p_game_id,auth.uid(),p_question_id,p_answer_index,ok,earned);
  insert into public.question_history(user_id,question_id) values(auth.uid(),p_question_id)
  on conflict(user_id,question_id) do nothing;
  update public.games set score=newscore, finished=(not ok) where id=p_game_id;

  return json_build_object('is_correct',ok,'correct_index',q.correct_index,
    'points_earned',earned,'new_score',newscore,'new_streak',newstreak);
end; $$;

revoke all on function public.submit_trivia_answer(uuid,uuid,int) from public;
grant execute on function public.submit_trivia_answer(uuid,uuid,int) to authenticated;

-- Preguntas iniciales de ejemplo. Agregá más filas para que haya variedad.
insert into public.questions(category,difficulty,prompt,options,correct_index) values
('Geografía',1,'¿Cuál es la capital de Uruguay?','["Montevideo","Asunción","Santiago","La Paz"]',0),
('Ciencia',1,'¿Qué planeta es conocido como el planeta rojo?','["Venus","Marte","Júpiter","Mercurio"]',1),
('Historia',1,'¿En qué continente se encuentra Egipto?','["Europa","Asia","África","Oceanía"]',2),
('Naturaleza',1,'¿Qué animal es un mamífero?','["Tiburón","Delfín","Pulpo","Trucha"]',1),
('Arte',1,'¿Quién pintó la Mona Lisa?','["Vincent van Gogh","Pablo Picasso","Leonardo da Vinci","Claude Monet"]',2),
('Deportes',2,'¿Cuántos jugadores por equipo hay en cancha en un partido de fútbol?','["9","10","11","12"]',2),
('Literatura',2,'¿Quién escribió Don Quijote de la Mancha?','["Federico García Lorca","Miguel de Cervantes","Lope de Vega","Francisco de Quevedo"]',1),
('Ciencia',2,'¿Qué gas absorben principalmente las plantas durante la fotosíntesis?','["Oxígeno","Nitrógeno","Dióxido de carbono","Hidrógeno"]',2),
('Historia',2,'¿En qué año llegó el ser humano a la Luna por primera vez?','["1965","1969","1972","1975"]',1),
('Música',2,'¿Qué instrumento tiene normalmente 88 teclas?','["Violín","Piano","Acordeón","Clarinete"]',1),
('Geografía',3,'¿Qué estrecho separa Asia de América del Norte?','["Gibraltar","Bering","Ormuz","Magallanes"]',1),
('Ciencia',3,'¿Cuál es la unidad de resistencia eléctrica?','["Voltio","Amperio","Ohmio","Vatio"]',2),
('Historia',3,'¿Qué tratado puso fin oficialmente a la Primera Guerra Mundial entre Alemania y los Aliados?','["Tratado de Utrecht","Tratado de Versalles","Tratado de Tordesillas","Tratado de París"]',1),
('Literatura',3,'¿Cuál de estas obras fue escrita por Mary Shelley?','["Drácula","Frankenstein","El retrato de Dorian Gray","Otra vuelta de tuerca"]',1),
('Ciencia',4,'¿Qué partícula mediadora está asociada a la interacción electromagnética?','["Gluón","Fotón","Bosón W","Gravitón"]',1),
('Geografía',4,'¿Cuál es el lago más profundo del mundo?','["Lago Victoria","Lago Superior","Lago Baikal","Lago Tanganica"]',2),
('Arte',4,'¿A qué movimiento se asocia principalmente Salvador Dalí?','["Cubismo","Surrealismo","Impresionismo","Futurismo"]',1),
('Ciencia',5,'¿Qué constante física representa aproximadamente 6,626 × 10⁻³⁴ J·s?','["Constante de Boltzmann","Constante de Planck","Número de Avogadro","Constante gravitacional"]',1),
('Historia',5,'¿Qué dinastía gobernaba China cuando comenzó la primera guerra del Opio en 1839?','["Ming","Qing","Han","Tang"]',1),
('Geografía',5,'¿Qué país tiene soberanía sobre el archipiélago de Svalbard?','["Dinamarca","Noruega","Islandia","Suecia"]',1)
on conflict do nothing;
