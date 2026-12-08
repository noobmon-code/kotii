-- Kotii beta com o Jev (modelo de decisão da TypeSafe, pela OpenRouter): na revisão da nota, o item que ficou como
-- produto novo ganha a sugestão do produto da casa que o Jev escolhe (função match-products). Só para quem tem a
-- liberação 'jev' em beta_access, dada à mão no editor SQL, como a do consultor:
--
--   insert into public.beta_access (user_id, household_id, feature)
--   values ('<id da pessoa>', '<id da casa>', 'jev');
--
-- Para tirar: delete from public.beta_access where user_id = '<id>' and household_id = '<casa>' and feature = 'jev';
--
-- Nada novo é guardado: a função só lê has_beta e devolve a escolha do Jev; o app sugere, e nada muda sem o toque.

alter table public.beta_access drop constraint beta_access_feature_check;
alter table public.beta_access add constraint beta_access_feature_check check (feature in ('finance', 'jev'));
