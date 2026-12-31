"use server";

import { getRange, PAGE_SIZE } from "@/lib/pagination";
import { createClient } from "@/utils/supabase/server";
import { logAction } from "@/actions/auditActions";
import { TpsInput, buildTpsCalculations } from "@/utils/tpsCalculations";
import { fetchCurrentUserRole, type RoleDetailItem, type RoleCouvertureData, type CouvertureLigneImpot } from "@/actions/liquidationActions";
import { tpsInputSchema } from "@/lib/schemas";
import { revalidateTag } from "next/cache";

export async function createLiquidationTps(data: TpsInput) {
  const validation = tpsInputSchema.safeParse(data);
  if (!validation.success) {
    const errorMsg = validation.error.errors.map(e => `${e.path.join(".")}: ${e.message}`).join(", ");
    throw new Error(`Données de liquidation TPS invalides: ${errorMsg}`);
  }
  const validatedData = validation.data as TpsInput;
  data = validatedData;

  const supabase = await createClient();

  const { error, data: result } = await supabase.rpc("creer_liquidation_tps", {
    p_nom_raison_sociale: data.nomRaisonSociale,
    p_ifu_nc: data.ifuNc,
    p_telephone: data.telephone || null,
    p_commune: data.commune.toUpperCase(),
    p_arrondissement: data.arrondissement.toUpperCase(),
    p_quartier: data.quartier.toUpperCase(),
    p_localisation: data.localisation || null,
    p_activite: data.activite,
    p_montant_autres_activites: Number(data.montantAutresActivites) || 0,
    p_acomptes_payes: Number(data.acomptesPayes) || 0,
    p_start_year: Number(data.startYear) || 2024,
  });

  if (error) {
    console.error("Erreur creation liquidation TPS:", error);
    throw error;
  }

  await logAction("CREATION_LIQUIDATION_TPS", {
    reference_tps: result?.reference_tps,
    commune: data.commune,
  });

  revalidateTag("admin-stats");
  return result;
}

export async function updateLiquidationTps(id: string, data: TpsInput) {
  const validation = tpsInputSchema.safeParse(data);
  if (!validation.success) {
    const errorMsg = validation.error.errors.map(e => `${e.path.join(".")}: ${e.message}`).join(", ");
    throw new Error(`Données de modification TPS invalides: ${errorMsg}`);
  }
  const validatedData = validation.data as TpsInput;
  data = validatedData;

  const supabase = await createClient();

  // On récupère la référence pour le log d'audit et les infos actuelles du contribuable
  const { data: currentLiq } = await supabase
    .from("tps_liquidations")
    .select("status, contribuable_id, reference_tps, contribuable:tps_contribuables(*)")
    .eq("id", id)
    .single();

  if (!currentLiq || currentLiq.status !== "EN_ATTENTE") {
    throw new Error("Seules les liquidations en attente peuvent être modifiées.");
  }

  // Calculs financiers côté serveur
  const tpsCalcule = Math.round(Number(data.montantAutresActivites) * 0.05);
  const impotDu = tpsCalcule + 4000;
  const resteDu = impotDu - Number(data.acomptesPayes);

  const contribId = currentLiq.contribuable_id;
  const normCommune = data.commune.toUpperCase();

  // Mettre à jour le contribuable (nom/raison sociale, téléphone)
  const { error: contribErr } = await supabase
    .from("tps_contribuables")
    .update({
      nom_raison_sociale: data.nomRaisonSociale,
      telephone: data.telephone || null,
    })
    .eq("id", contribId);

  if (contribErr) throw contribErr;

  // Mettre à jour la liquidation (localisation + montants)
  const { error: liqErr } = await supabase
    .from("tps_liquidations")
    .update({
      commune: normCommune,
      arrondissement: data.arrondissement.toUpperCase(),
      quartier: data.quartier.toUpperCase(),
      localisation: data.localisation || null,
      activite: data.activite,
      montant_autres_activites: Number(data.montantAutresActivites) || 0,
      tps_calcule: tpsCalcule,
      impot_du: impotDu,
      acomptes_payes: Number(data.acomptesPayes) || 0,
      reste_du: resteDu,
      start_year: Number(data.startYear) || 2024,
    })
    .eq("id", id);

  if (liqErr) throw liqErr;

  await logAction("MODIFICATION_LIQUIDATION_TPS", {
    liquidation_id: id,
    reference_tps: currentLiq.reference_tps,
    commune: data.commune,
  });

  revalidateTag("admin-stats");
  return { success: true };
}

export async function fetchPendingLiquidationsTps(params: { page: number }) {
  const supabase = await createClient();
  const [from, to] = getRange(params.page, PAGE_SIZE);

  const { data, error, count } = await supabase
    .from("tps_liquidations")
    .select("*, contribuable:tps_contribuables(*)", { count: "exact" })
    .eq("status", "EN_ATTENTE")
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) throw error;

  return {
    data: (data || []) as any[],
    totalCount: count || 0,
  };
}

export async function cancelLiquidationTps(id: string) {
  const supabase = await createClient();

  const { data: currentLiq } = await supabase
    .from("tps_liquidations")
    .select("reference_tps")
    .eq("id", id)
    .single();

  const { error } = await supabase
    .from("tps_liquidations")
    .update({ status: "ANNULE" })
    .eq("id", id);

  if (error) throw error;

  await logAction("ANNULATION_LIQUIDATION_TPS", {
    liquidation_id: id,
    reference_tps: currentLiq?.reference_tps
  });
  revalidateTag("admin-stats");
  return { success: true };
}

export async function validerPaiementTps(id: string) {
  const supabase = await createClient();

  const { data: currentLiq } = await supabase
    .from("tps_liquidations")
    .select("reference_tps")
    .eq("id", id)
    .single();

  const { data, error } = await supabase.rpc("valider_paiement_tps", {
    p_liquidation_id: id,
  });

  if (error) {
    console.error("Erreur RPC valider_paiement_tps:", error);
    throw error;
  }

  await logAction("VALIDATION_PAIEMENT_TPS", {
    liquidation_id: id,
    reference_tps: currentLiq?.reference_tps,
    role_id: data?.role_id,
    first_article_num: data?.first_article_num,
    last_article_num: data?.last_article_num,
  });

  revalidateTag("admin-stats");
  return data;
}

export async function fetchAvisValidesTps(params: { page: number }) {
  const supabase = await createClient();
  const [from, to] = getRange(params.page, PAGE_SIZE);

  const { data, error, count } = await supabase
    .from("tps_liquidations")
    .select("*, contribuable:tps_contribuables(*), articles:tps_articles(*, role:tps_roles(*))", { count: "exact" })
    .eq("status", "VALIDE")
    .order("validated_at", { ascending: false })
    .range(from, to);

  if (error) throw error;

  return {
    data: (data || []) as any[],
    totalCount: count || 0,
  };
}

export async function incrementTpsDownloadCount(liquidationId: string) {
  const supabase = await createClient();

  // 1. Fetch current download count
  const { data, error: fetchError } = await supabase
    .from("tps_liquidations")
    .select("download_count")
    .eq("id", liquidationId)
    .single();

  if (fetchError) throw fetchError;
  const currentCount = data?.download_count || 0;

  // 2. Update with incremented value
  const { error: updateError } = await supabase
    .from("tps_liquidations")
    .update({ download_count: currentCount + 1 })
    .eq("id", liquidationId);

  if (updateError) throw updateError;
}

export async function fetchRolesTps() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tps_roles")
    .select(`
      *,
      tps_articles (
        id,
        numero_article,
        liquidation_id,
        liquidation:tps_liquidations (
          impot_du
        )
      )
    `)
    .order("commune", { ascending: true })
    .order("numero_role", { ascending: true });

  if (error) throw error;
  
  return (data || []).map((role: any) => {
    const articles = role.tps_articles || [];
    const dernier_article = articles.reduce((max: number, art: any) => Math.max(max, art.numero_article), 0);
    
    // Regrouper par liquidation pour calculer nb_recouvrements et total_droits
    const liqMap = new Map<string, number>();
    articles.forEach((art: any) => {
      if (art.liquidation_id && !liqMap.has(art.liquidation_id)) {
        const liq = Array.isArray(art.liquidation) ? art.liquidation[0] : art.liquidation;
        liqMap.set(art.liquidation_id, Number(liq?.impot_du) || 0);
      }
    });

    const nb_recouvrements = liqMap.size;
    let total_droits = 0;
    liqMap.forEach((amount) => {
      total_droits += amount;
    });

    const { tps_articles, ...roleWithoutArticles } = role;
    return {
      ...roleWithoutArticles,
      nb_recouvrements,
      total_droits,
      dernier_article,
    };
  });
}

export async function fetchRoleDetailsTps(roleId: string): Promise<RoleDetailItem[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("tps_articles")
    .select("*, liquidation:tps_liquidations(*, contribuable:tps_contribuables(*))")
    .eq("role_id", roleId)
    .order("numero_article", { ascending: true });

  if (error) throw error;
  if (!data) return [];

  const liqGroupMap = new Map<string, {
    reference: string;
    ifu_npi: string;
    destinataire: string;
    articles: number[];
    total_droits: number;
  }>();

  for (const item of data) {
    const liq = Array.isArray(item.liquidation) ? item.liquidation[0] : item.liquidation;
    const contrib = liq?.contribuable ? (Array.isArray(liq.contribuable) ? liq.contribuable[0] : liq.contribuable) : null;
    const liqId = item.liquidation_id;

    if (!liqGroupMap.has(liqId)) {
      liqGroupMap.set(liqId, {
        reference: liq?.reference_tps || "-",
        ifu_npi: contrib?.ifu_nc || "-",
        destinataire: contrib?.nom_raison_sociale || "-",
        articles: [item.numero_article],
        total_droits: Number(liq?.impot_du) || 0,
      });
    } else {
      liqGroupMap.get(liqId)!.articles.push(item.numero_article);
    }
  }

  return Array.from(liqGroupMap.values()).map((group) => {
    const sortedArt = group.articles.sort((a, b) => a - b);
    let articlesRange = "-";
    if (sortedArt.length === 1) {
      articlesRange = `Art. ${sortedArt[0]}`;
    } else if (sortedArt.length > 1) {
      articlesRange = `Art. ${sortedArt[0]} à ${sortedArt[sortedArt.length - 1]}`;
    }

    return {
      reference: group.reference,
      ifu_npi: group.ifu_npi,
      destinataire: group.destinataire,
      articles_range: articlesRange,
      total_droits: group.total_droits,
    };
  });
}

export async function getRoleCouvertureDataTps(roleId: string): Promise<RoleCouvertureData> {
  const supabase = await createClient();

  const { data: role, error: roleError } = await supabase
    .from("tps_roles")
    .select("id, numero_role, commune, annee")
    .eq("id", roleId)
    .single();

  if (roleError || !role) throw new Error("Rôle TPS introuvable.");

  const { data: articles, error: articlesError } = await supabase
    .from("tps_articles")
    .select(`
      id,
      numero_article,
      liquidation:tps_liquidations (
        id,
        tps_calcule,
        portb,
        impot_du
      )
    `)
    .eq("role_id", roleId)
    .order("numero_article", { ascending: true });

  if (articlesError) throw articlesError;

  const allArticles = articles ?? [];
  let premierArticle = Infinity;
  let dernierArticle = 0;

  const seenLiqIds = new Set<string>();
  let totalTpsCalcule = 0;
  let totalPortb = 0;
  let totalGeneral = 0;

  for (const art of allArticles) {
    const numArt = Number(art.numero_article) || 0;
    if (numArt > 0 && numArt < premierArticle) premierArticle = numArt;
    if (numArt > dernierArticle) dernierArticle = numArt;

    const liq = Array.isArray(art.liquidation) ? art.liquidation[0] : art.liquidation;
    if (liq && !seenLiqIds.has(liq.id)) {
      seenLiqIds.add(liq.id);
      totalTpsCalcule += Number(liq.tps_calcule) || 0;
      totalPortb += Number(liq.portb) || 4000;
      totalGeneral += Number(liq.impot_du) || 0;
    }
  }

  const nbCotes = seenLiqIds.size;

  const lignes_impot: CouvertureLigneImpot[] = [
    {
      nature_impot: "TAXE PROFESSIONNELLE SYNTHETIQUE (TPS)",
      nb_cotes: nbCotes,
      droit_simple: totalTpsCalcule,
      penalite: 0,
      total: totalTpsCalcule,
    },
    {
      nature_impot: "PRELEVEMENT ORTB (P-ORTB)",
      nb_cotes: nbCotes,
      droit_simple: totalPortb,
      penalite: 0,
      total: totalPortb,
    },
  ];

  return {
    commune: role.commune,
    numero_role: Number(role.numero_role),
    annee: Number(role.annee),
    premier_article: premierArticle === Infinity ? 0 : premierArticle,
    dernier_article: dernierArticle,
    total_general: totalGeneral,
    total_droits_simple: totalGeneral,
    total_penalites: 0,
    lignes_impot,
    tax_type: "TPS",
  };
}

export async function cloturerRoleTps(
  commune: string,
  roleId?: string,
  cloturerExercice = false
) {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("cloturer_role_tps", {
    p_commune: commune.toUpperCase(),
    p_role_id: roleId ?? null,
    p_cloturer_exercice: cloturerExercice,
  });

  if (error) {
    console.error("Erreur RPC cloturer_role_tps:", error);
    throw error;
  }

  await logAction("CLOTURE_ROLE_TPS", {
    commune: commune,
    role_id: roleId ?? data?.role_cloture_id ?? null,
    annee: data?.annee ?? null,
    exercice_cloture: Boolean(data?.exercice_cloture),
    nouveau_numero_role: data?.nouveau_numero_role ?? null,
  });

  revalidateTag("admin-stats");
  return data;
}

/** Modifie une liquidation TPS VALIDE existante (Réservé Inspecteur/Admin, si le rôle est ACTIF) */
export async function updatePaidTpsLiquidation(
  liquidationId: string,
  data: TpsInput
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();

    // 1. Récupérer l'utilisateur courant et son rôle
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return { success: false, error: "Vous devez être authentifié pour modifier." };
    }

    const currentRole = await fetchCurrentUserRole();
    if (currentRole !== "ADMIN" && currentRole !== "INSPECTEUR") {
      return { success: false, error: "Seuls les inspecteurs et administrateurs peuvent modifier une liquidation validée." };
    }

    // 2. Vérifier que la liquidation est bien VALIDE et rattachée à un rôle ACTIF
    const { data: currentLiq, error: getError } = await supabase
      .from("tps_liquidations")
      .select(`
        status, reference_tps, contribuable_id,
        activite, montant_autres_activites, tps_calcule, portb, impot_du, acomptes_payes, reste_du, start_year,
        commune, arrondissement, quartier, localisation,
        contribuable:tps_contribuables (
          id, nom_raison_sociale, ifu_nc, telephone
        )
      `)
      .eq("id", liquidationId)
      .maybeSingle();

    if (getError) {
      console.error("updateLiquidationTps getError:", getError);
    }

    if (getError || !currentLiq) {
      return { success: false, error: "Liquidation TPS introuvable." };
    }

    if (currentLiq.status !== "VALIDE") {
      return { success: false, error: "Seules les liquidations validées peuvent être modifiées dans l'historique." };
    }

    const { data: articles, error: artError } = await supabase
      .from("tps_articles")
      .select(`
        id,
        numero_article,
        role:tps_roles (
          id,
          status
        )
      `)
      .eq("liquidation_id", liquidationId);

    if (artError) {
      console.error("updateLiquidationTps artError:", artError);
    }

    if (artError || !articles || articles.length === 0) {
      return { success: false, error: "Aucun article de recouvrement associé à cette liquidation." };
    }

    // Prendre le premier article pour vérifier le statut du rôle
    const firstArticle = articles[0];
    const role = Array.isArray(firstArticle.role) ? firstArticle.role[0] : firstArticle.role;
    if (!role || role.status !== "ACTIF") {
      return { success: false, error: "Ce rôle TPS est déjà clôturé. Les modifications sont impossibles." };
    }

    // Sauvegarder les données avant modification pour le log d'audit
    const contrib = currentLiq.contribuable;
    const contribData = Array.isArray(contrib) ? contrib[0] : contrib;
    const data_avant: TpsInput = {
      nomRaisonSociale: contribData?.nom_raison_sociale || "",
      ifuNc: contribData?.ifu_nc || "",
      telephone: contribData?.telephone || "",
      commune: currentLiq.commune || "",
      arrondissement: currentLiq.arrondissement || "",
      quartier: currentLiq.quartier || "",
      localisation: currentLiq.localisation || "",
      activite: currentLiq.activite || "",
      montantAutresActivites: currentLiq.montant_autres_activites ?? 0,
      acomptesPayes: currentLiq.acomptes_payes ?? 0,
      startYear: currentLiq.start_year ?? 2023,
    };

    // 3. Vérifier si le nouvel IFU NC est déjà utilisé par un autre contribuable
    const { data: existingContrib } = await supabase
      .from("tps_contribuables")
      .select("id, nom_raison_sociale")
      .eq("ifu_nc", data.ifuNc)
      .neq("id", currentLiq.contribuable_id)
      .maybeSingle();

    const oldContribId = currentLiq.contribuable_id;
    let finalContribId = oldContribId;

    if (existingContrib) {
      const cleanName = (n: string) => n.trim().toUpperCase().replace(/\s+/g, " ");
      if (cleanName(existingContrib.nom_raison_sociale) === cleanName(data.nomRaisonSociale)) {
        finalContribId = existingContrib.id;
      } else {
        return { 
          success: false, 
          error: `Cet IFU NC est déjà associé au contribuable "${existingContrib.nom_raison_sociale}" dans le système.` 
        };
      }
    }

    // 4. Mettre à jour le contribuable TPS (identité uniquement)
    if (finalContribId === oldContribId) {
      const { error: contribError } = await supabase
        .from("tps_contribuables")
        .update({
          nom_raison_sociale: data.nomRaisonSociale,
          ifu_nc: data.ifuNc,
          telephone: data.telephone || null,
        })
        .eq("id", oldContribId);

      if (contribError) return { success: false, error: "Erreur lors de la mise à jour du contribuable TPS." };
    } else {
      await supabase
        .from("tps_contribuables")
        .update({
          telephone: data.telephone || null,
        })
        .eq("id", finalContribId);
    }

    // 5. Recalculer les droits TPS
    const calculations = buildTpsCalculations(data);

    // 6. Mettre à jour la liquidation TPS (localisation + données)
    const { error: liqError } = await supabase
      .from("tps_liquidations")
      .update({
        contribuable_id: finalContribId,
        commune: data.commune.toUpperCase(),
        arrondissement: data.arrondissement.toUpperCase(),
        quartier: data.quartier.toUpperCase(),
        localisation: data.localisation || null,
        activite: data.activite,
        montant_autres_activites: Number(data.montantAutresActivites) || 0,
        tps_calcule: calculations.tpsCalcule,
        portb: calculations.portb,
        impot_du: calculations.impotDu,
        acomptes_payes: Number(data.acomptesPayes) || 0,
        reste_du: calculations.resteDu,
        start_year: calculations.startYear,
      })
      .eq("id", liquidationId);

    if (liqError) return { success: false, error: "Erreur lors de la mise à jour de la liquidation TPS." };

    // Nettoyer l'ancien contribuable TPS s'il est orphelin
    if (finalContribId !== oldContribId) {
      const { count } = await supabase
        .from("tps_liquidations")
        .select("id", { count: "exact", head: true })
        .eq("contribuable_id", oldContribId);

      if (count === 0) {
        await supabase.from("tps_contribuables").delete().eq("id", oldContribId);
      }
    }

    // 7. Mettre à jour les exercices dans les tps_articles
    const sortedArticles = [...articles].sort((a: any, b: any) => a.numero_article - b.numero_article);
    for (let i = 0; i < sortedArticles.length; i++) {
      const art = sortedArticles[i];
      await supabase
        .from("tps_articles")
        .update({
          exercice: calculations.startYear + i,
        })
        .eq("id", art.id);
    }

    // 8. Logger l'action
    await logAction("MODIFICATION_FINANCIERE_LIQUIDATION_TPS_VALIDE", {
      reference_tps: currentLiq.reference_tps,
      user_id: user.id,
      role: currentRole,
      data_avant: data_avant,
      data_apres: data
    });

    revalidateTag("admin-stats");
    return { success: true };
  } catch (e: any) {
    console.error("updatePaidTpsLiquidation error:", e);
    return { success: false, error: e?.message || "Une erreur inattendue est survenue." };
  }
}

