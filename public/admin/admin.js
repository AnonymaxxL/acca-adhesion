/* ==========================================================
   ACCA – Espace administration
   Remplace le Google Sheets : liste, décisions, export.
   ========================================================== */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const state = { demandes: [], filtre: "En attente", recherche: "", courante: null };

  /* ---------- Appels au serveur ---------- */
  async function api(path, { method = "GET", body } = {}) {
    const init = { method, headers: {}, credentials: "same-origin" };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await fetch("/api/admin" + path, init);
    } catch {
      throw new Error("Connexion impossible. Vérifiez votre connexion internet.");
    }
    const data = await response.json().catch(() => null);
    if (response.status === 401 && path !== "/connexion") {
      showLogin();
      throw new Error("Votre session a expiré. Reconnectez-vous.");
    }
    if (!response.ok || !data || !data.ok) {
      throw new Error((data && data.message) || "Une erreur est survenue. Réessayez.");
    }
    return data;
  }

  function showError(box, error) {
    box.textContent = error ? error.message || String(error) : "";
    box.hidden = !error;
  }

  /* ---------- Outils d'affichage ---------- */
  function formatDateTime(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  }

  function formatBirthDate(value) {
    const d = new Date(value + "T00:00:00");
    return Number.isNaN(d.getTime())
      ? value
      : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  }

  function normalize(text) {
    return String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function badge(statut) {
    const span = document.createElement("span");
    const kind = { "En attente": "attente", "Accepté": "accepte", "Refusé": "refuse" }[statut];
    span.className = "badge badge-" + kind;
    span.textContent = statut;
    return span;
  }

  function markerSent(marker) {
    return /^(Envoyé|Simulé)/.test(String(marker || "").replace(/^(Accepté|Refusé) — /, ""));
  }

  function decisionSentForCurrent(d) {
    const prefix = d.statut + " — ";
    return d.decision_notifiee.startsWith(prefix) && markerSent(d.decision_notifiee);
  }

  /* ---------- Connexion ---------- */
  function showLogin() {
    $("loading").hidden = true;
    $("appView").hidden = true;
    $("session").hidden = true;
    $("loginView").hidden = false;
    if ($("detail").open) $("detail").close();
    $("loginEmail").focus();
  }

  function showApp(me) {
    $("loading").hidden = true;
    $("loginView").hidden = true;
    $("appView").hidden = false;
    $("session").hidden = false;
    $("adminName").textContent = me.nom;
    $("testBanner").hidden = !me.modeTest;
    loadList();
  }

  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = $("loginBtn");
    button.disabled = true;
    showError($("loginError"), null);
    try {
      await api("/connexion", {
        method: "POST",
        body: { email: $("loginEmail").value, motDePasse: $("loginPassword").value },
      });
      $("loginPassword").value = "";
      showApp(await api("/moi"));
    } catch (error) {
      showError($("loginError"), error);
    } finally {
      button.disabled = false;
    }
  });

  $("logoutBtn").addEventListener("click", async () => {
    try {
      await api("/deconnexion", { method: "POST" });
    } finally {
      showLogin();
    }
  });

  /* ---------- Liste ---------- */
  async function loadList() {
    showError($("listError"), null);
    try {
      state.demandes = (await api("/demandes")).demandes;
      renderList();
    } catch (error) {
      showError($("listError"), error);
    }
  }

  function renderList() {
    const counts = { "": state.demandes.length, "En attente": 0, "Accepté": 0, "Refusé": 0 };
    state.demandes.forEach((d) => counts[d.statut]++);
    document.querySelectorAll("#tabs .tab").forEach((tab) => {
      tab.setAttribute("aria-pressed", String(tab.dataset.filter === state.filtre));
      tab.querySelector(".count").textContent = "(" + counts[tab.dataset.filter] + ")";
    });

    const search = normalize(state.recherche.trim());
    const visible = state.demandes.filter(
      (d) =>
        (!state.filtre || d.statut === state.filtre) &&
        (!search || normalize([d.prenom, d.nom, d.email, d.ville].join(" ")).includes(search))
    );

    const rows = $("rows");
    rows.replaceChildren();
    visible.forEach((d) => {
      const tr = document.createElement("tr");

      const date = document.createElement("td");
      date.textContent = formatDateTime(d.cree_le);

      const person = document.createElement("td");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "link-btn person";
      open.dataset.id = d.id;
      open.textContent = d.prenom + " " + d.nom;
      const email = document.createElement("span");
      email.className = "sub";
      email.textContent = d.email;
      person.append(open, email);

      const city = document.createElement("td");
      city.textContent = d.ville;

      const status = document.createElement("td");
      status.append(badge(d.statut));
      if (d.decide_par) {
        const by = document.createElement("span");
        by.className = "sub";
        by.textContent = "par " + d.decide_par;
        status.append(by);
      }

      const mails = document.createElement("td");
      const failed = [d.mail_confirmation, d.decision_notifiee].some((m) => /Échec|En attente :/.test(m));
      mails.className = failed ? "mail-warn" : "mail-ok";
      mails.textContent = failed ? "⚠ À vérifier" : "✓";

      tr.append(date, person, city, status, mails);
      rows.append(tr);
    });
    $("emptyList").hidden = visible.length > 0;
  }

  $("tabs").addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    state.filtre = tab.dataset.filter;
    renderList();
  });

  $("search").addEventListener("input", (e) => {
    state.recherche = e.target.value;
    renderList();
  });

  $("rows").addEventListener("click", (e) => {
    const button = e.target.closest("[data-id]");
    if (button) openDetail(Number(button.dataset.id));
  });

  /* ---------- Détail ---------- */
  async function openDetail(id) {
    showError($("listError"), null);
    try {
      state.courante = (await api("/demandes/" + id)).demande;
      renderDetail();
      if (!$("detail").open) $("detail").showModal();
    } catch (error) {
      showError($("listError"), error);
    }
  }

  function renderDetail() {
    const d = state.courante;
    $("detailTitle").textContent = d.prenom + " " + d.nom;
    $("detailStatus").replaceChildren(badge(d.statut));
    $("refuseBox").hidden = true;
    showError($("detailError"), null);

    const yes = (v) => (v ? "Oui" : "Non");
    const groups = [
      {
        title: "Candidat",
        rows: [
          ["Date de naissance", formatBirthDate(d.naissance)],
          ["Situation", d.situation === "Autre" ? "Autre : " + d.situation_autre : d.situation],
          ["Adresse e-mail", d.email],
          ["Téléphone", d.telephone],
          ["Adresse", d.adresse + "\n" + d.code_postal + " " + d.ville],
        ],
      },
      {
        title: "Démarche",
        rows: [
          ["Motivation", d.motivation],
          ["Connu par", d.connu === "Autre" ? "Autre : " + d.connu_autre : d.connu],
          [
            "Participation",
            d.participation_autre
              ? d.participation.replace("Autre", "Autre : " + d.participation_autre)
              : d.participation,
          ],
        ],
      },
      {
        title: "Engagements",
        rows: [
          ["Statuts acceptés", yes(d.statuts_acceptes)],
          ["Droits civiques", yes(d.droits_civiques)],
          ["Consentement données", yes(d.consentement_donnees)],
          ["Actualités de l'ACCA", yes(d.newsletter)],
        ],
      },
      {
        title: "Suivi",
        rows: [
          ["Reçue le", formatDateTime(d.cree_le)],
          ["Décision", d.decide_le ? formatDateTime(d.decide_le) + " par " + d.decide_par : ""],
          ...(d.statut === "Refusé" ? [["Motif du refus", d.motif_refus]] : []),
          ["Accusé de réception", d.mail_confirmation],
          ["Notification secrétariat", d.mail_secretariat],
          ["E-mail de décision", d.decision_notifiee],
        ],
      },
    ];

    const body = $("detailBody");
    body.replaceChildren();
    groups.forEach((g) => {
      const group = document.createElement("section");
      group.className = "recap-group";
      const h3 = document.createElement("h3");
      h3.textContent = g.title;
      const head = document.createElement("div");
      head.className = "recap-head";
      head.append(h3);
      const dl = document.createElement("dl");
      g.rows.forEach(([label, value]) => {
        const row = document.createElement("div");
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.textContent = value || "Non renseigné";
        if (!value) dd.className = "empty";
        else if (/Échec|En attente :/.test(value)) dd.className = "marker-fail";
        row.append(dt, dd);
        dl.append(row);
      });
      group.append(head, dl);
      body.append(group);
    });

    renderActions(d);
  }

  function actionButton(label, className, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", handler);
    return button;
  }

  function renderActions(d) {
    const box = $("detailActions");
    box.replaceChildren();
    const name = d.prenom + " " + d.nom;

    if (d.statut === "En attente") {
      box.append(
        actionButton("Accepter", "btn btn-primary", () => {
          if (confirm("Accepter la demande de " + name + " ?\nUn e-mail avec le lien de paiement HelloAsso lui sera envoyé.")) {
            act("/decision", { statut: "Accepté" });
          }
        }),
        actionButton("Refuser", "btn btn-secondary", () => {
          $("refuseBox").hidden = false;
          $("motif").value = "";
          $("motif").focus();
        })
      );
    } else {
      box.append(
        actionButton("Remettre en attente", "btn btn-secondary", () => {
          if (confirm("Remettre la demande de " + name + " en attente ?\nAucun e-mail n'est envoyé.")) {
            act("/decision", { statut: "En attente" });
          }
        })
      );
      if (!decisionSentForCurrent(d)) {
        box.append(
          actionButton("Renvoyer l'e-mail de décision", "btn btn-primary", () =>
            act("/renvoyer", { type: "decision" })
          )
        );
      }
    }

    if (/^Échec/.test(d.mail_confirmation)) {
      box.append(
        actionButton("Renvoyer l'accusé de réception", "btn btn-secondary", () =>
          act("/renvoyer", { type: "confirmation" })
        )
      );
    }

    const spacer = document.createElement("span");
    spacer.className = "spacer";
    box.append(
      spacer,
      actionButton("Supprimer la demande", "link-btn link-danger", async () => {
        if (!confirm("Supprimer définitivement la demande de " + name + " ?\nCette action est irréversible.")) return;
        try {
          await api("/demandes/" + d.id, { method: "DELETE" });
          $("detail").close();
          loadList();
        } catch (error) {
          showError($("detailError"), error);
        }
      })
    );
  }

  async function act(action, body) {
    const d = state.courante;
    const buttons = document.querySelectorAll("#detail button");
    buttons.forEach((b) => (b.disabled = true));
    showError($("detailError"), null);
    try {
      state.courante = (await api("/demandes/" + d.id + action, { method: "POST", body })).demande;
      renderDetail();
      loadList();
    } catch (error) {
      showError($("detailError"), error);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }

  $("confirmRefuse").addEventListener("click", () => {
    const motif = $("motif").value.trim();
    if (!motif) {
      showError($("detailError"), new Error("Indiquez le motif du refus : il sera envoyé au candidat."));
      $("motif").focus();
      return;
    }
    act("/decision", { statut: "Refusé", motif });
  });

  $("cancelRefuse").addEventListener("click", () => {
    $("refuseBox").hidden = true;
  });

  $("closeDetail").addEventListener("click", () => $("detail").close());

  /* ---------- Démarrage ---------- */
  api("/moi").then(showApp, () => showLogin());
})();
