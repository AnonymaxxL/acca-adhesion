/* ==========================================================
   ACCA – Espace administration
   Remplace le Google Sheets : liste, décisions, export, équipe.
   ========================================================== */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const VIEWS = ["loading", "loginView", "forgotView", "linkView", "appView"];
  const state = { moi: null, demandes: [], filtre: "En attente", recherche: "", courante: null, jeton: "" };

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
    if (response.status === 401 && path !== "/connexion" && path !== "/moi") {
      showLogin();
      throw new Error("Votre session a expiré. Reconnectez-vous.");
    }
    if (!response.ok || !data || !data.ok) {
      throw new Error((data && data.message) || "Une erreur est survenue. Réessayez.");
    }
    return data;
  }

  function showMessage(box, message) {
    box.textContent = message || "";
    box.hidden = !message;
  }

  function showError(box, error) {
    showMessage(box, error ? error.message || String(error) : "");
  }

  // Désactive les boutons d'un formulaire pendant un envoi.
  async function busy(container, task) {
    const buttons = container.querySelectorAll("button");
    buttons.forEach((b) => (b.disabled = true));
    try {
      return await task();
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }

  function showView(name) {
    VIEWS.forEach((view) => ($(view).hidden = view !== name));
    $("session").hidden = name !== "appView";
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
    return d.decision_notifiee.startsWith(d.statut + " — ") && markerSent(d.decision_notifiee);
  }

  function actionButton(label, className, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", handler);
    return button;
  }

  /* ---------- Connexion ---------- */
  function showLogin(info) {
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
    showView("loginView");
    showMessage($("loginInfo"), info);
    $(($("loginEmail").value ? "loginPassword" : "loginEmail")).focus();
  }

  function showApp(me) {
    state.moi = me;
    showView("appView");
    $("adminName").textContent = me.nom;
    $("testBanner").hidden = !me.modeTest;
    showMailAlert(me.alerteEmail);
    loadList();
  }

  /* ---------- Alerte : Brevo refuse d'envoyer les e-mails ---------- */
  function showMailAlert(alert, extra) {
    $("mailAlert").hidden = !alert;
    if (!alert) return;
    $("mailAlertText").textContent = alert.message;
    $("mailAlertDate").textContent = extra || "Dernière vérification : " + formatDateTime(alert.verifieLe) + ".";
  }

  $("mailAlertCheck").addEventListener("click", () =>
    busy($("mailAlert"), async () => {
      try {
        const result = await api("/brevo/verifier", { method: "POST" });
        // Panne passagère de Brevo : l'alerte reste, avec la raison.
        showMailAlert(result.alerteEmail, result.resultat.ok === null ? result.resultat.message : "");
      } catch (error) {
        showMailAlert({ message: $("mailAlertText").textContent }, error.message);
      }
    })
  );

  $("loginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showError($("loginError"), null);
    busy($("loginForm"), async () => {
      try {
        await api("/connexion", {
          method: "POST",
          body: { email: $("loginEmail").value, motDePasse: $("loginPassword").value },
        });
        $("loginPassword").value = "";
        showMessage($("loginInfo"), "");
        showApp(await api("/moi"));
      } catch (error) {
        showError($("loginError"), error);
      }
    });
  });

  $("logoutBtn").addEventListener("click", async () => {
    try {
      await api("/deconnexion", { method: "POST" });
    } finally {
      showLogin();
    }
  });

  document.querySelectorAll("[data-view]").forEach((button) =>
    button.addEventListener("click", () => {
      const view = button.dataset.view;
      if (view === "forgotView") {
        $("forgotEmail").value = $("loginEmail").value;
        showMessage($("forgotDone"), "");
        showError($("forgotError"), null);
        showView("forgotView");
        $("forgotEmail").focus();
      } else {
        showLogin();
      }
    })
  );

  /* ---------- Mot de passe oublié ---------- */
  $("forgotForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showError($("forgotError"), null);
    showMessage($("forgotDone"), "");
    busy($("forgotForm"), async () => {
      try {
        const result = await api("/mot-de-passe-oublie", {
          method: "POST",
          body: { email: $("forgotEmail").value },
        });
        showMessage($("forgotDone"), result.message + " Pensez à regarder dans les courriers indésirables.");
      } catch (error) {
        showError($("forgotError"), error);
      }
    });
  });

  /* ---------- Choix du mot de passe depuis un lien ---------- */
  $("linkForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showError($("linkError"), null);
    const password = $("linkPassword").value;
    if (password.length < 10) {
      showError($("linkError"), new Error("Le mot de passe doit faire au moins 10 caractères."));
      return;
    }
    if (password !== $("linkConfirm").value) {
      showError($("linkError"), new Error("Les deux mots de passe ne sont pas identiques."));
      return;
    }
    busy($("linkForm"), async () => {
      try {
        const result = await api("/definir-mot-de-passe", {
          method: "POST",
          body: { jeton: state.jeton, motDePasse: password },
        });
        state.jeton = "";
        $("linkPassword").value = "";
        $("linkConfirm").value = "";
        $("loginEmail").value = result.email;
        showLogin("Mot de passe enregistré. Vous pouvez maintenant vous connecter.");
      } catch (error) {
        showError($("linkError"), error);
      }
    });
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
      if (d.carte_numero) {
        const card = document.createElement("span");
        card.className = "sub card-line" + (d.carte_active ? "" : " card-off");
        card.textContent = "Carte " + cardCode(d.carte_numero) + (d.carte_active ? "" : " · désactivée");
        status.append(card);
      } else if (d.statut === "Accepté") {
        const send = document.createElement("button");
        send.type = "button";
        send.className = "btn btn-secondary btn-mini";
        send.dataset.cardFor = d.id;
        send.textContent = "Envoyer la carte";
        send.title = "À faire une fois la cotisation reçue sur HelloAsso";
        status.append(send);
      }

      const mails = document.createElement("td");
      const failed = [d.mail_confirmation, d.decision_notifiee, d.carte_envoi].some((m) => /Échec|En attente :/.test(m));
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
    const send = e.target.closest("[data-card-for]");
    if (send) {
      sendCardFromList(Number(send.dataset.cardFor));
      return;
    }
    const button = e.target.closest("[data-id]");
    if (button) openDetail(Number(button.dataset.id));
  });

  /* ---------- Carte de membre ---------- */
  function cardCode(numero) {
    return "ACCA-" + String(numero).padStart(4, "0");
  }

  function confirmCard(d) {
    return confirm(
      "Confirmez-vous que " + d.prenom + " " + d.nom + " a réglé sa cotisation ?\n" +
        "Sa carte de membre numérique va lui être envoyée par e-mail."
    );
  }

  // Message après l'envoi : la carte est créée même si l'e-mail n'est pas parti.
  function cardResult(demande) {
    const c = demande.carte;
    const name = demande.prenom + " " + demande.nom;
    return /^Échec/.test(c.envoi)
      ? "Carte " + c.code + " créée, mais l'e-mail n'est pas parti. Ouvrez la demande de " + name + " pour la renvoyer ou copier son lien."
      : "Carte " + c.code + " envoyée à " + name + ".";
  }

  function sendCardFromList(id) {
    const d = state.demandes.find((x) => x.id === id);
    if (!d || !confirmCard(d)) return;
    showError($("listError"), null);
    showMessage($("listInfo"), "");
    busy($("rows"), async () => {
      try {
        const { demande } = await api("/demandes/" + id + "/carte", { method: "POST" });
        showMessage($("listInfo"), cardResult(demande));
        await loadList();
      } catch (error) {
        showError($("listError"), error);
      }
    });
  }

  function cardState(d) {
    const c = d.carte;
    if (!c.active) return "Désactivée le " + formatDateTime(c.desactivee_le) + " : la carte affiche « Carte non valide ».";
    if (d.statut !== "Accepté") return "Non valide tant que la demande n'est pas acceptée.";
    return "Active";
  }

  async function copyCardLink(button, link) {
    try {
      await navigator.clipboard.writeText(link);
      button.textContent = "Lien copié ✓";
    } catch {
      window.prompt("Copiez le lien de la carte :", link);
    }
  }

  /* ---------- Détail d'une demande ---------- */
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
    if (d.carte) {
      groups.push({
        title: "Carte de membre",
        rows: [
          ["N° de membre", d.carte.code],
          ["Cotisation reçue le", formatDateTime(d.carte.cotisation_le) + " (confirmée par " + d.carte.confirmee_par + ")"],
          ["E-mail de la carte", d.carte.envoi],
          ["État", cardState(d)],
        ],
      });
    } else if (d.statut === "Accepté") {
      groups.push({
        title: "Carte de membre",
        rows: [["Cotisation", "Pas encore confirmée. Dès que le paiement HelloAsso est reçu, cliquez sur « Cotisation reçue : envoyer la carte »."]],
      });
    }

    const body = $("detailBody");
    body.replaceChildren();
    groups.forEach((g) => {
      const group = document.createElement("section");
      group.className = "recap-group";
      const head = document.createElement("div");
      head.className = "recap-head";
      const h3 = document.createElement("h3");
      h3.textContent = g.title;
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
      const c = d.carte;
      if (d.statut === "Accepté" && !c) {
        box.append(
          actionButton("Cotisation reçue : envoyer la carte", "btn btn-primary", () => {
            if (confirmCard(d)) act("/carte");
          })
        );
      }
      if (c) {
        if (c.active && d.statut === "Accepté") {
          box.append(actionButton("Renvoyer la carte", "btn btn-secondary", () => act("/carte/renvoyer")));
        }
        const view = document.createElement("a");
        view.className = "btn btn-secondary";
        view.href = c.lien;
        view.target = "_blank";
        view.rel = "noopener";
        view.textContent = "Voir la carte";
        const copy = actionButton("Copier le lien de la carte", "link-btn", () => copyCardLink(copy, c.lien));
        box.append(view, copy);
      }
      box.append(
        actionButton("Remettre en attente", "btn btn-secondary", () => {
          const warning = c ? "\nSa carte de membre ne sera plus valide tant que la demande ne sera pas de nouveau acceptée." : "";
          if (confirm("Remettre la demande de " + name + " en attente ?\nAucun e-mail n'est envoyé." + warning)) {
            act("/decision", { statut: "En attente" });
          }
        })
      );
      if (c && !c.active) {
        box.append(actionButton("Réactiver la carte", "btn btn-secondary", () => act("/carte/etat", { active: true })));
      }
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
    box.append(spacer);
    if (d.carte && d.carte.active) {
      box.append(
        actionButton("Désactiver la carte", "link-btn link-danger", () => {
          if (
            confirm(
              "Désactiver la carte de membre de " + name + " ?\n" +
                "À faire en cas de radiation (par exemple 6 mois de cotisation impayée). " +
                "La carte affichera « Carte non valide ». Vous pourrez la réactiver."
            )
          ) {
            act("/carte/etat", { active: false });
          }
        })
      );
    }
    box.append(
      actionButton("Supprimer la demande", "link-btn link-danger", async () => {
        const card = d.carte ? "\nSa carte de membre " + d.carte.code + " sera aussi supprimée." : "";
        if (!confirm("Supprimer définitivement la demande de " + name + " ?\nCette action est irréversible." + card)) return;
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

  function act(action, body) {
    showError($("detailError"), null);
    return busy($("detail"), async () => {
      try {
        const id = state.courante.id;
        state.courante = (await api("/demandes/" + id + action, { method: "POST", body })).demande;
        renderDetail();
        loadList();
      } catch (error) {
        showError($("detailError"), error);
      }
    });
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

  /* ---------- Équipe ---------- */
  function showLink(result, name) {
    let text;
    if (result.envoye && result.modeTest) {
      text = "Mode test : l'e-mail pour " + name + " s'affiche dans le terminal. Vous pouvez aussi lui transmettre ce lien :";
    } else if (result.envoye) {
      text = "E-mail envoyé à " + name + ". S'il ne le reçoit pas, transmettez-lui ce lien vous-même (WhatsApp, SMS…) :";
    } else {
      text = "L'e-mail n'a pas pu partir. Transmettez ce lien à " + name + " vous-même (WhatsApp, SMS…) :";
    }
    $("teamLinkText").textContent = text;
    $("teamLink").value = result.lien;
    $("copyLink").textContent = "Copier";
    $("teamLinkBox").hidden = false;
  }

  async function loadTeam() {
    showError($("teamError"), null);
    try {
      const { equipe, moi } = await api("/equipe");
      const list = $("teamList");
      list.replaceChildren();
      equipe.forEach((member) => {
        const li = document.createElement("li");
        const who = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = member.nom + (member.id === moi ? " (vous)" : "");
        const email = document.createElement("span");
        email.className = "sub";
        email.textContent = member.email + (member.actif ? "" : " · invitation en attente");
        who.append(name, email);

        const actions = document.createElement("div");
        actions.className = "team-actions";
        actions.append(
          actionButton(member.actif ? "Nouveau mot de passe" : "Renvoyer l'invitation", "link-btn", () =>
            busy($("teamDialog"), async () => {
              showError($("teamError"), null);
              try {
                showLink(await api("/equipe/" + member.id + "/lien", { method: "POST" }), member.nom);
              } catch (error) {
                showError($("teamError"), error);
              }
            })
          )
        );
        if (member.id !== moi) {
          actions.append(
            actionButton("Retirer", "link-btn link-danger", () => {
              if (!confirm("Retirer l'accès de " + member.nom + " ?\nCette personne ne pourra plus se connecter.")) return;
              busy($("teamDialog"), async () => {
                try {
                  await api("/equipe/" + member.id, { method: "DELETE" });
                  loadTeam();
                } catch (error) {
                  showError($("teamError"), error);
                }
              });
            })
          );
        }
        li.append(who, actions);
        list.append(li);
      });
    } catch (error) {
      showError($("teamError"), error);
    }
  }

  $("teamBtn").addEventListener("click", () => {
    $("teamLinkBox").hidden = true;
    $("teamDialog").showModal();
    loadTeam();
  });

  $("teamForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showError($("teamError"), null);
    $("teamLinkBox").hidden = true;
    const name = $("teamName").value.trim();
    busy($("teamForm"), async () => {
      try {
        const result = await api("/equipe", {
          method: "POST",
          body: { nom: name, email: $("teamEmail").value },
        });
        $("teamName").value = "";
        $("teamEmail").value = "";
        showLink(result, name);
        loadTeam();
      } catch (error) {
        showError($("teamError"), error);
      }
    });
  });

  $("copyLink").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("teamLink").value);
      $("copyLink").textContent = "Copié ✓";
    } catch {
      $("teamLink").select();
    }
  });

  /* ---------- Lien de paiement HelloAsso ---------- */
  function showPayLink(data) {
    const link = $("payCurrent");
    if (data.lien) {
      link.href = data.lien;
      link.textContent = data.lien;
    } else {
      link.removeAttribute("href");
      link.textContent = "Aucun lien pour le moment : les e-mails d'acceptation attendent un lien.";
    }
    $("payInfo").textContent = data.parDefaut
      ? "Lien d'origine du site."
      : "Changé le " + formatDateTime(data.modifieLe) + " par " + data.modifiePar + ".";
  }

  $("payBtn").addEventListener("click", async () => {
    $("payForm").reset();
    showError($("payError"), null);
    $("payDone").hidden = true;
    $("payCurrent").textContent = "Chargement…";
    $("payCurrent").removeAttribute("href");
    $("payInfo").textContent = "";
    $("payDialog").showModal();
    try {
      showPayLink(await api("/reglages/helloasso"));
    } catch (error) {
      $("payCurrent").textContent = "";
      showError($("payError"), error);
    }
  });

  $("payForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showError($("payError"), null);
    $("payDone").hidden = true;
    busy($("payForm"), async () => {
      try {
        const data = await api("/reglages/helloasso", { method: "POST", body: { lien: $("payLink").value } });
        showPayLink(data);
        $("payForm").reset();
        showMessage(
          $("payDone"),
          "Lien enregistré : les prochains e-mails d'acceptation contiendront ce lien. Cliquez dessus pour vérifier qu'il ouvre bien le choix de la formule."
        );
      } catch (error) {
        showError($("payError"), error);
      }
    });
  });

  /* ---------- Mon mot de passe ---------- */
  $("accountBtn").addEventListener("click", () => {
    $("accountForm").reset();
    showError($("accountError"), null);
    $("accountDone").hidden = true;
    $("accountDialog").showModal();
  });

  $("accountForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showError($("accountError"), null);
    $("accountDone").hidden = true;
    const next = $("newPassword").value;
    if (next.length < 10) {
      showError($("accountError"), new Error("Le nouveau mot de passe doit faire au moins 10 caractères."));
      return;
    }
    if (next !== $("confirmPassword").value) {
      showError($("accountError"), new Error("Les deux nouveaux mots de passe ne sont pas identiques."));
      return;
    }
    busy($("accountForm"), async () => {
      try {
        await api("/compte/mot-de-passe", {
          method: "POST",
          body: { actuel: $("currentPassword").value, nouveau: next },
        });
        $("accountForm").reset();
        $("accountDone").hidden = false;
      } catch (error) {
        showError($("accountError"), error);
      }
    });
  });

  /* ---------- Fenêtres ---------- */
  document.querySelectorAll("dialog [data-close]").forEach((button) =>
    button.addEventListener("click", () => button.closest("dialog").close())
  );

  /* ---------- Démarrage ---------- */
  // Lien reçu par e-mail : le jeton est gardé en mémoire et retiré de la barre d'adresse.
  function openLinkFromAddress() {
    const link = /^#jeton=([\w-]+)$/.exec(location.hash);
    if (!link) return false;
    state.jeton = link[1];
    history.replaceState(null, "", location.pathname);
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
    $("linkForm").reset();
    showError($("linkError"), null);
    showView("linkView");
    $("linkPassword").focus();
    return true;
  }

  // Le lien peut aussi être collé dans un onglet où l'espace admin est déjà ouvert.
  window.addEventListener("hashchange", openLinkFromAddress);

  if (!openLinkFromAddress()) {
    api("/moi").then(showApp, () => showLogin());
  }
})();
