-- Semilla SOLO del Supabase local (supabase db reset). Contraseña de todas: prueba-1234.
-- uuid fijos para que las pruebas y los otros agentes puedan nombrarlos.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', p.id, 'authenticated', 'authenticated', p.email,
  extensions.crypt('prueba-1234', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nombre', p.nombre), now(), now(),
  '', '', '', ''
from (values
  ('00000000-0000-4000-a000-000000000001'::uuid, 'fernando@prueba.local', 'Fernando'),
  ('00000000-0000-4000-a000-000000000002'::uuid, 'luis@prueba.local', 'Luis'),
  ('00000000-0000-4000-a000-000000000003'::uuid, 'navarro@prueba.local', 'Navarro'),
  ('00000000-0000-4000-a000-000000000004'::uuid, 'coord@prueba.local', 'Coord'),
  ('00000000-0000-4000-a000-000000000005'::uuid, 'mateo@prueba.local', 'Mateo'),
  ('00000000-0000-4000-a000-000000000006'::uuid, 'lucia@prueba.local', 'Lucía'),
  ('00000000-0000-4000-a000-000000000007'::uuid, 'ana@prueba.local', 'Ana'),
  ('00000000-0000-4000-a000-000000000008'::uuid, 'hugo@prueba.local', 'Hugo')
) as p (id, email, nombre);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       now(), now(), now()
from auth.users u
where u.email like '%@prueba.local';

-- El disparador ya creó las personas como pendientes: la semilla las deja activas.
update public.persona set estado = 'activa' where email like '%@prueba.local';
update public.persona set es_superadmin = true where email = 'fernando@prueba.local';

insert into public.cliente (id, nombre) values
  ('01JCJ0HN000000000000000000', 'Hugo · Digital Guidance'),
  ('01JCCR1S000000000000000000', 'Fernando Ortiz');

insert into public.membresia (id, persona_id, cliente_id, rol, responsable_id, en_prueba) values
  ('01JMEMBLUIS00000000000000', '00000000-0000-4000-a000-000000000002', '01JCJ0HN000000000000000000', 'admin', null, false),
  ('01JMEMBNAVARRO00000000000', '00000000-0000-4000-a000-000000000003', '01JCJ0HN000000000000000000', 'director', null, false),
  ('01JMEMBCOORD0000000000000', '00000000-0000-4000-a000-000000000004', '01JCJ0HN000000000000000000', 'admin_clippers', null, false),
  ('01JMEMBMATEO0000000000000', '00000000-0000-4000-a000-000000000005', '01JCJ0HN000000000000000000', 'clipper', '00000000-0000-4000-a000-000000000004', true),
  ('01JMEMBLUCIA0000000000000', '00000000-0000-4000-a000-000000000006', '01JCJ0HN000000000000000000', 'clipper', '00000000-0000-4000-a000-000000000004', false),
  ('01JMEMBANA000000000000000', '00000000-0000-4000-a000-000000000007', '01JCCR1S000000000000000000', 'clipper', null, false),
  ('01JMEMBHUGO0000000000000', '00000000-0000-4000-a000-000000000008', '01JCJ0HN000000000000000000', 'usuario', null, false);

insert into public.cuenta_social (id, cliente_id, red, usuario, clipper_id, compartida) values
  ('01JCUENTAHUGOMATEO0000000', '01JCJ0HN000000000000000000', 'instagram', 'hugo.clips.mateo', '00000000-0000-4000-a000-000000000005', false),
  ('01JCUENTAHUGOLUCIA0000000', '01JCJ0HN000000000000000000', 'tiktok', 'hugo.clips.lucia', '00000000-0000-4000-a000-000000000006', false),
  ('01JCUENTAHUGOOFICIAL00000', '01JCJ0HN000000000000000000', 'instagram', 'hugoestudiooficial', null, true),
  ('01JCUENTACRISANA00000000', '01JCCR1S000000000000000000', 'instagram', 'fernando.clips.ana', '00000000-0000-4000-a000-000000000007', false);

insert into public.publicacion (id, cliente_id, cuenta_social_id, persona_id, version_id, huella_dhash, tipo, estado, publicada_en) values
  ('01JPUBHUGOMATEO000000000', '01JCJ0HN000000000000000000', '01JCUENTAHUGOMATEO0000000', '00000000-0000-4000-a000-000000000005', '01JVERSEMILLA0000000000001', '0f0f0f0f0f0f0f0f', 'trial', 'publicada', now()),
  ('01JPUBHUGOLUCIA000000000', '01JCJ0HN000000000000000000', '01JCUENTAHUGOLUCIA0000000', '00000000-0000-4000-a000-000000000006', '01JVERSEMILLA0000000000002', 'f0f0f0f0f0f0f0f0', 'feed', 'publicada', now()),
  ('01JPUBCRISANA0000000000', '01JCCR1S000000000000000000', '01JCUENTACRISANA00000000', '00000000-0000-4000-a000-000000000007', '01JVERSEMILLA0000000000003', 'aaaaaaaaaaaaaaaa', 'feed', 'publicada', now());

insert into public.actividad (id, cliente_id, persona_id, rol, quien, tipo, donde, resultado) values
  ('01JACTHUGO00000000000000', '01JCJ0HN000000000000000000', '00000000-0000-4000-a000-000000000005', 'clipper', 'Mateo', 'publicar', 'app', 'ok'),
  ('01JACTCRIS00000000000000', '01JCCR1S000000000000000000', '00000000-0000-4000-a000-000000000007', 'clipper', 'Ana', 'publicar', 'app', 'ok');
