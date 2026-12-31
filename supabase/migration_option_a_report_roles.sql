-- ============================================================================
-- MIGRATION : OPTION A - CONTINUITE DES ROLES ACTIFS AU CHANGEMENT D'ANNEE
--             ET CLOTURE CIBLEE PAR ROLE_ID / EXERCICE (TFU & TPS)
-- Date      : 2026-12-31
-- ============================================================================
-- Comportement :
-- 1. Tant qu'un role est ACTIF pour une commune (ex: annee 2026 en janvier 2027),
--    les validations de paiement (TFU et TPS) continuent d'utiliser ce role actif
--    jusqu'a sa cloture manuelle par l'utilisateur.
-- 2. Le decoupage automatique a 100 articles reste sur la meme annee que le role
--    actif afin de ne pas melanger les exercices en cours de validation.
-- 3. La cloture (cloturer_role_actif / cloturer_role_tps) cible desormais
--    explicitement le role par p_role_id (avec compatibilite si p_role_id est NULL)
--    et accepte p_cloturer_exercice :
--      - TRUE  : cloture le role sans ouvrir de nouveau role sur l'ancienne annee
--                (le prochain paiement ouvrira automatiquement l'annee courante).
--      - FALSE : cloture le role et ouvre le role N+1 sur la meme annee.
-- 4. Lorsqu'aucun role ACTIF n'existe pour une commune TFU, le numero initial
--    configure dans role_commune_settings est relu (defaut 1).
-- ============================================================================

-- 1. VALIDER_PAIEMENT_LIQUIDATION (TFU)
-------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.valider_paiement_liquidation(
  p_liquidation_id UUID
) RETURNS JSONB AS $$
DECLARE
  v_liq                    RECORD;
  v_contrib                RECORD;
  v_role_id                UUID;
  v_role_num               INTEGER;
  v_role_year              INTEGER;
  v_current_year           INTEGER := EXTRACT(YEAR FROM CURRENT_DATE);
  v_last_article_num       INTEGER := 0;
  v_exercise_year          INTEGER;
  v_base                   NUMERIC;
  v_taux                   NUMERIC;
  v_droit                  NUMERIC;
  v_nature_impot           TEXT;
  v_type_bien              TEXT;
  v_commune                TEXT;
  v_arrondissement         TEXT;
  v_quartier               TEXT;
  v_location_str           TEXT;
  v_desc                   TEXT;
  i                        INTEGER;
  v_articles_requis        INTEGER;

  v_active_role_id         UUID;
  v_active_role_num        INTEGER;
  v_active_role_year       INTEGER;
  v_active_recouvrement_id UUID := NULL;
  v_first_article_num      INTEGER := NULL;
  v_last_inserted_art      INTEGER := NULL;
BEGIN
  SELECT * INTO v_liq FROM public.liquidations WHERE id = p_liquidation_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Liquidation introuvable';
  END IF;

  IF v_liq.status = 'PAYE' THEN
    RAISE EXCEPTION 'Cette liquidation a deja ete payee et validee.';
  END IF;

  SELECT * INTO v_contrib FROM public.contribuables WHERE id = v_liq.contribuable_id;

  v_commune        := v_liq.commune;
  v_arrondissement := v_liq.arrondissement;
  v_quartier       := v_liq.quartier;

  -- Option A : recuperer le role ACTIF en cours (meme s'il appartient a l'annee precedente)
  SELECT id, numero_role, annee INTO v_role_id, v_role_num, v_role_year
  FROM public.roles
  WHERE commune = v_commune
    AND status = 'ACTIF'
  ORDER BY annee ASC, created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    v_role_year := v_current_year;

    SELECT COALESCE(s.initial_numero_role, 1) INTO v_role_num
    FROM public.role_commune_settings s
    WHERE s.commune = v_commune AND s.annee = v_role_year;

    IF v_role_num IS NULL THEN
      v_role_num := 1;
    END IF;

    INSERT INTO public.roles (commune, annee, numero_role, status)
    VALUES (v_commune, v_role_year, v_role_num, 'ACTIF')
    RETURNING id, numero_role, annee INTO v_role_id, v_role_num, v_role_year;
  END IF;

  SELECT COALESCE(MAX(ar.numero_article), 0) INTO v_last_article_num
  FROM public.articles_recouvrement ar
  JOIN public.recouvrements r ON ar.recouvrement_id = r.id
  WHERE r.role_id = v_role_id;

  IF v_last_article_num >= 100 THEN
    RAISE EXCEPTION 'Le role % (commune: %, annee: %) a deja atteint la limite de 100 articles. Veuillez le cloturer avant de valider.',
      v_role_num, v_commune, v_role_year;
  END IF;

  v_type_bien := CASE
    WHEN UPPER(COALESCE(v_liq.type_bien, 'NON_BATI')) = 'BATI' THEN 'BATI'
    ELSE 'NON_BATI'
  END;

  IF v_type_bien = 'NON_BATI' THEN
    IF v_liq.selected_years IS NOT NULL AND array_length(v_liq.selected_years, 1) > 0 THEN
      v_articles_requis := array_length(v_liq.selected_years, 1);
    ELSE
      v_articles_requis := 4;
    END IF;
  ELSIF v_liq.is_loue THEN
    v_articles_requis := 3;
  ELSE
    v_articles_requis := 1;
  END IF;

  UPDATE public.liquidations
  SET status       = 'PAYE',
      validated_by = auth.uid(),
      validated_at = now()
  WHERE id = p_liquidation_id;

  v_location_str := UPPER(COALESCE(v_commune, '') || '/' || COALESCE(v_arrondissement, '') || '/' || COALESCE(v_quartier, ''));

  v_active_role_id   := v_role_id;
  v_active_role_num  := v_role_num;
  v_active_role_year := v_role_year;

  FOR i IN 0..(v_articles_requis - 1) LOOP
    IF v_last_article_num = 100 THEN
      UPDATE public.roles SET status = 'CLOTURE' WHERE id = v_active_role_id;

      INSERT INTO public.roles (commune, annee, numero_role, status)
      VALUES (v_commune, v_active_role_year, v_active_role_num + 1, 'ACTIF')
      RETURNING id, numero_role, annee INTO v_active_role_id, v_active_role_num, v_active_role_year;

      v_last_article_num := 0;
      v_active_recouvrement_id := NULL;
    END IF;

    IF v_active_recouvrement_id IS NULL THEN
      INSERT INTO public.recouvrements (liquidation_id, role_id, contribuable_id)
      VALUES (p_liquidation_id, v_active_role_id, v_contrib.id)
      RETURNING id INTO v_active_recouvrement_id;
    END IF;

    IF v_type_bien = 'NON_BATI' THEN
      v_base := COALESCE(v_liq.superficie_imposable, v_liq.superficie) * v_liq.valeur_locative;
      IF v_liq.superficie_imposable IS NOT NULL
         AND v_liq.superficie_imposable > 0
         AND v_liq.superficie_imposable < v_liq.superficie THEN
        v_desc := 'PARCELLE DE ' || v_liq.superficie || ' M2 SISE A ' || v_location_str || ' AVEC EXONERATION PARTIELLE';
      ELSE
        v_desc := 'PARCELLE DE ' || v_liq.superficie || ' M2 SISE A ' || v_location_str;
      END IF;

      IF v_liq.selected_years IS NOT NULL AND array_length(v_liq.selected_years, 1) > 0 THEN
        v_exercise_year := v_liq.selected_years[i + 1];
      ELSE
        v_exercise_year := v_liq.start_year + i;
      END IF;

      IF v_exercise_year = 2023 THEN
        v_nature_impot := 'TFU/FNB';
        v_taux := 0.04;
      ELSE
        v_nature_impot := 'TFU/FNB';
        v_taux := 0.05;
      END IF;
      v_droit := v_base * v_taux;

    ELSIF v_type_bien = 'BATI' AND NOT COALESCE(v_liq.is_loue, FALSE) THEN
      v_exercise_year := v_liq.start_year;
      v_base          := v_liq.valeur_locative;
      v_taux          := 0.06;
      v_droit         := v_base * v_taux;
      v_desc          := COALESCE(NULLIF(v_liq.description, ''), 'PROPRIETE SISE A ' || v_location_str);
      v_nature_impot  := 'TFU/FB';

    ELSE
      IF i = 0 THEN
        v_exercise_year := v_liq.start_year - 1;
        v_base          := COALESCE(v_liq.valeur_irf, 0);
        v_taux          := 0.12;
        v_droit         := v_base * v_taux;
        v_desc          := 'MICRO FONCIER - ' || v_location_str;
        v_nature_impot  := 'IRF';
      ELSIF i = 1 THEN
        v_exercise_year := v_liq.start_year;
        v_base          := 0;
        v_taux          := 0;
        v_droit         := 4000;
        v_desc          := 'PRELEVEMENT ORTB - ' || v_location_str;
        v_nature_impot  := 'P-ORTB';
      ELSE
        v_exercise_year := v_liq.start_year;
        v_base          := v_liq.valeur_locative;
        v_taux          := 0.06;
        v_droit         := v_base * v_taux;
        v_desc          := COALESCE(NULLIF(v_liq.description, ''), 'PROPRIETE SISE A ' || v_location_str);
        v_nature_impot  := 'TFU/FB';
      END IF;
    END IF;

    v_last_article_num := v_last_article_num + 1;
    INSERT INTO public.articles_recouvrement (
      recouvrement_id, numero_article, exercice, nature_impot,
      localisation, description, base, taux, droit_simple, penalite, acompte_paye, reste_du
    ) VALUES (
      v_active_recouvrement_id, v_last_article_num, v_exercise_year, v_nature_impot,
      v_location_str, v_desc, v_base, v_taux, v_droit, 0, 0, v_droit
    );

    IF v_first_article_num IS NULL THEN
      v_first_article_num := v_last_article_num;
    END IF;
    v_last_inserted_art := v_last_article_num;
  END LOOP;

  RETURN jsonb_build_object(
    'recouvrement_id',   v_active_recouvrement_id,
    'role_id',           v_active_role_id,
    'numero_role',       v_active_role_num,
    'commune',           v_commune,
    'annee',             v_active_role_year,
    'first_article_num', v_first_article_num,
    'last_article_num',  v_last_inserted_art
  );
END;
$$ LANGUAGE plpgsql;

-- 2. VALIDER_PAIEMENT_TPS (TPS)
-------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.valider_paiement_tps(
  p_liquidation_id UUID
) RETURNS JSONB AS $$
DECLARE
  v_liq                    RECORD;
  v_contrib                RECORD;
  v_role_id                UUID;
  v_role_num               INTEGER;
  v_role_year              INTEGER;
  v_current_year           INTEGER := EXTRACT(YEAR FROM CURRENT_DATE);
  v_last_article_num       INTEGER := 0;
  v_commune                TEXT;
  i                        INTEGER;

  v_active_role_id         UUID;
  v_active_role_num        INTEGER;
  v_active_role_year       INTEGER;
  v_first_article_num      INTEGER := NULL;
  v_last_inserted_art      INTEGER := NULL;
BEGIN
  SELECT * INTO v_liq FROM public.tps_liquidations WHERE id = p_liquidation_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Liquidation TPS introuvable';
  END IF;

  IF v_liq.status = 'VALIDE' THEN
    RAISE EXCEPTION 'Cet avis TPS a deja ete valide.';
  END IF;

  SELECT * INTO v_contrib FROM public.tps_contribuables WHERE id = v_liq.contribuable_id;

  v_commune := v_liq.commune;

  -- Option A : recuperer le role TPS ACTIF en cours (meme s'il appartient a l'annee precedente)
  SELECT id, numero_role, annee INTO v_role_id, v_role_num, v_role_year
  FROM public.tps_roles
  WHERE commune = v_commune
    AND status = 'ACTIF'
  ORDER BY annee ASC, created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    v_role_year := v_current_year;

    INSERT INTO public.tps_roles (commune, annee, numero_role, status)
    VALUES (v_commune, v_role_year, 1, 'ACTIF')
    RETURNING id, numero_role, annee INTO v_role_id, v_role_num, v_role_year;
  END IF;

  SELECT COALESCE(MAX(ta.numero_article), 0) INTO v_last_article_num
  FROM public.tps_articles ta
  WHERE ta.role_id = v_role_id;

  IF v_last_article_num >= 100 THEN
    RAISE EXCEPTION 'Le role TPS actuel pour % (annee: %) a deja atteint la limite de 100 articles. Veuillez le cloturer avant de valider.',
      v_commune, v_role_year;
  END IF;

  UPDATE public.tps_liquidations
  SET
    status = 'VALIDE',
    validated_by = auth.uid(),
    validated_at = now()
  WHERE id = p_liquidation_id;

  v_active_role_id   := v_role_id;
  v_active_role_num  := v_role_num;
  v_active_role_year := v_role_year;

  FOR i IN 0..1 LOOP
    IF v_last_article_num = 100 THEN
      UPDATE public.tps_roles SET status = 'CLOTURE' WHERE id = v_active_role_id;

      INSERT INTO public.tps_roles (commune, annee, numero_role, status)
      VALUES (v_commune, v_active_role_year, v_active_role_num + 1, 'ACTIF')
      RETURNING id, numero_role, annee INTO v_active_role_id, v_active_role_num, v_active_role_year;

      v_last_article_num := 0;
    END IF;

    v_last_article_num := v_last_article_num + 1;
    INSERT INTO public.tps_articles (
      liquidation_id, role_id, numero_article, exercice, annee_mise_recouvrement
    ) VALUES (
      p_liquidation_id, v_active_role_id, v_last_article_num, v_liq.start_year + i, v_active_role_year
    );

    IF v_first_article_num IS NULL THEN
      v_first_article_num := v_last_article_num;
    END IF;
    v_last_inserted_art := v_last_article_num;
  END LOOP;

  RETURN jsonb_build_object(
    'role_id',           v_active_role_id,
    'numero_role',       v_active_role_num,
    'commune',           v_commune,
    'annee',             v_active_role_year,
    'first_article_num', v_first_article_num,
    'last_article_num',  v_last_inserted_art
  );
END;
$$ LANGUAGE plpgsql;

-- 3. CLOTURER_ROLE_ACTIF (TFU) - ciblage par p_role_id + option bascule exercice
-------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.cloturer_role_actif(TEXT);

CREATE OR REPLACE FUNCTION public.cloturer_role_actif(
  p_commune           TEXT,
  p_role_id           UUID DEFAULT NULL,
  p_cloturer_exercice BOOLEAN DEFAULT FALSE
) RETURNS JSONB AS $$
DECLARE
  v_role_id      UUID;
  v_commune      TEXT := UPPER(p_commune);
  v_old_num      INTEGER;
  v_old_year     INTEGER;
  v_new_num      INTEGER := NULL;
  v_target_year  INTEGER;
  v_current_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE);
BEGIN
  IF p_role_id IS NOT NULL THEN
    SELECT id, commune, numero_role, annee
    INTO v_role_id, v_commune, v_old_num, v_old_year
    FROM public.roles
    WHERE id = p_role_id
      AND status = 'ACTIF'
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Role actif introuvable ou deja cloture.';
    END IF;
  ELSE
    SELECT id, commune, numero_role, annee
    INTO v_role_id, v_commune, v_old_num, v_old_year
    FROM public.roles
    WHERE commune = UPPER(p_commune)
      AND status = 'ACTIF'
    ORDER BY annee ASC, created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_role_id IS NOT NULL THEN
    UPDATE public.roles SET status = 'CLOTURE' WHERE id = v_role_id;

    IF COALESCE(p_cloturer_exercice, FALSE) THEN
      -- Bascule d'exercice : ne pas rouvrir de role sur l'ancienne annee.
      -- Le prochain paiement creera automatiquement le role de l'annee courante.
      RETURN jsonb_build_object(
        'commune',             v_commune,
        'annee',               v_old_year,
        'role_cloture_id',     v_role_id,
        'ancien_numero_role',  v_old_num,
        'exercice_cloture',    TRUE,
        'nouveau_numero_role', NULL
      );
    END IF;

    v_target_year := v_old_year;
    v_new_num     := v_old_num + 1;
  ELSE
    IF COALESCE(p_cloturer_exercice, FALSE) THEN
      RETURN jsonb_build_object(
        'commune',             v_commune,
        'annee',               v_current_year,
        'role_cloture_id',     NULL,
        'ancien_numero_role',  NULL,
        'exercice_cloture',    TRUE,
        'nouveau_numero_role', NULL
      );
    END IF;

    v_target_year := v_current_year;

    SELECT COALESCE(s.initial_numero_role, 1) INTO v_new_num
    FROM public.role_commune_settings s
    WHERE s.commune = v_commune AND s.annee = v_target_year;

    IF v_new_num IS NULL THEN
      v_new_num := 1;
    END IF;
  END IF;

  INSERT INTO public.roles (commune, annee, numero_role, status)
  VALUES (v_commune, v_target_year, v_new_num, 'ACTIF');

  RETURN jsonb_build_object(
    'commune',             v_commune,
    'annee',               v_target_year,
    'role_cloture_id',     v_role_id,
    'ancien_numero_role',  v_old_num,
    'exercice_cloture',    FALSE,
    'nouveau_numero_role', v_new_num
  );
END;
$$ LANGUAGE plpgsql;

-- 4. CLOTURER_ROLE_TPS (TPS) - ciblage par p_role_id + option bascule exercice
-------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.cloturer_role_tps(TEXT);

CREATE OR REPLACE FUNCTION public.cloturer_role_tps(
  p_commune           TEXT,
  p_role_id           UUID DEFAULT NULL,
  p_cloturer_exercice BOOLEAN DEFAULT FALSE
) RETURNS JSONB AS $$
DECLARE
  v_role_id      UUID;
  v_commune      TEXT := UPPER(p_commune);
  v_old_num      INTEGER;
  v_old_year     INTEGER;
  v_new_num      INTEGER := NULL;
  v_target_year  INTEGER;
  v_current_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE);
BEGIN
  IF p_role_id IS NOT NULL THEN
    SELECT id, commune, numero_role, annee
    INTO v_role_id, v_commune, v_old_num, v_old_year
    FROM public.tps_roles
    WHERE id = p_role_id
      AND status = 'ACTIF'
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Role TPS actif introuvable ou deja cloture.';
    END IF;
  ELSE
    SELECT id, commune, numero_role, annee
    INTO v_role_id, v_commune, v_old_num, v_old_year
    FROM public.tps_roles
    WHERE commune = UPPER(p_commune)
      AND status = 'ACTIF'
    ORDER BY annee ASC, created_at ASC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_role_id IS NOT NULL THEN
    UPDATE public.tps_roles SET status = 'CLOTURE' WHERE id = v_role_id;

    IF COALESCE(p_cloturer_exercice, FALSE) THEN
      RETURN jsonb_build_object(
        'commune',             v_commune,
        'annee',               v_old_year,
        'role_cloture_id',     v_role_id,
        'ancien_numero_role',  v_old_num,
        'exercice_cloture',    TRUE,
        'nouveau_numero_role', NULL
      );
    END IF;

    v_target_year := v_old_year;
    v_new_num     := v_old_num + 1;
  ELSE
    IF COALESCE(p_cloturer_exercice, FALSE) THEN
      RETURN jsonb_build_object(
        'commune',             v_commune,
        'annee',               v_current_year,
        'role_cloture_id',     NULL,
        'ancien_numero_role',  NULL,
        'exercice_cloture',    TRUE,
        'nouveau_numero_role', NULL
      );
    END IF;

    v_target_year := v_current_year;
    v_new_num     := 1;
  END IF;

  INSERT INTO public.tps_roles (commune, annee, numero_role, status)
  VALUES (v_commune, v_target_year, v_new_num, 'ACTIF');

  RETURN jsonb_build_object(
    'commune',             v_commune,
    'annee',               v_target_year,
    'role_cloture_id',     v_role_id,
    'ancien_numero_role',  v_old_num,
    'exercice_cloture',    FALSE,
    'nouveau_numero_role', v_new_num
  );
END;
$$ LANGUAGE plpgsql;
