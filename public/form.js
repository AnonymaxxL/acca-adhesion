/* ==========================================================
   ACCA – Formulaire d'adhésion en 3 étapes
   1. Informations   2. Démarche   3. Récapitulatif  → envoi
   ========================================================== */
(() => {
  "use strict";

  const TOTAL_STEPS = 3;

  const form = document.getElementById("adhesionForm");
  const steps = [...form.querySelectorAll(".step")];
  const progressBar = document.getElementById("progressBar");
  const progressTrack = document.getElementById("progressTrack");
  const progressText = document.getElementById("progressText");
  const recapBox = document.getElementById("recap");
  const submitBtn = document.getElementById("submitBtn");
  const formStartedAt = Date.now();

  let current = 1;
  let returnToRecap = false; // vrai quand l'utilisateur est venu modifier depuis le récapitulatif

  /* ---------- Règles de validation (une par champ) ---------- */
  const rules = {
    prenom: (el) => (el.value.trim().length >= 2 ? "" : "Indiquez votre prénom."),
    nom: (el) => (el.value.trim().length >= 2 ? "" : "Indiquez votre nom."),

    naissance: (el) => {
      if (!el.value) return "Indiquez votre date de naissance.";
      const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(el.value);
      if (!parts) return "Cette date n'est pas valide.";

      const year = Number(parts[1]);
      const month = Number(parts[2]);
      const day = Number(parts[3]);
      const birthDate = new Date(year, month - 1, day);
      if (
        year < 1900 ||
        birthDate.getFullYear() !== year ||
        birthDate.getMonth() !== month - 1 ||
        birthDate.getDate() !== day
      ) {
        return "Cette date n'est pas valide.";
      }

      const today = new Date();
      const age =
        today.getFullYear() -
        year -
        (today.getMonth() < month - 1 ||
        (today.getMonth() === month - 1 && today.getDate() < day)
          ? 1
          : 0);

      if (birthDate > new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
        return "La date de naissance ne peut pas être dans le futur.";
      }
      return age >= 18 ? "" : "Vous devez avoir au moins 18 ans pour adhérer.";
    },

    situationAutre: (el) => (el.value.trim() ? "" : "Précisez votre situation."),

    email: (el) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(el.value.trim())
        ? ""
        : "Indiquez une adresse e-mail valide (ex. prenom.nom@exemple.fr).",

    telephone: (el) => {
      const digits = el.value.replace(/[\s.\-()]/g, "");
      return /^\+?\d{8,15}$/.test(digits)
        ? ""
        : "Indiquez un numéro valide (ex. 06 12 34 56 78 ou +33 6 12 34 56 78).";
    },

    adresse: (el) => (el.value.trim().length >= 5 ? "" : "Indiquez votre adresse."),
    cp: (el) =>
      /^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/.test(el.value.trim())
        ? ""
        : "Indiquez un code postal valide (lettres, chiffres, espaces et tirets uniquement).",
    ville: (el) => (el.value.trim().length >= 2 ? "" : "Indiquez votre ville."),

    motivation: (el) =>
      el.value.trim().length >= 15
        ? ""
        : "Dites-nous en quelques mots pourquoi vous souhaitez nous rejoindre (15 caractères minimum).",

    connuAutre: (el) => (el.value.trim() ? "" : "Précisez comment vous avez connu l'ACCA."),
    participationAutre: (el) => (el.value.trim() ? "" : "Précisez votre participation."),

    accepteStatuts: (el) => (el.checked ? "" : "Vous devez accepter les statuts pour continuer."),
    droitsCiviques: (el) =>
      el.checked ? "" : "Vous devez déclarer jouir de vos droits civiques pour continuer.",
    consentDonnees: (el) =>
      el.checked ? "" : "Votre accord est nécessaire pour traiter votre demande.",
  };

  /* ---------- Messages d'erreur ---------- */
  function setError(el, message) {
    const box = document.getElementById(el.id + "-error");
    if (box) box.textContent = message;
    if (message) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }

  function checkField(el) {
    const rule = rules[el.name];
    const message = rule ? rule(el) : "";
    setError(el, message);
    return !message;
  }

  // Valide tous les champs d'une étape. Renvoie true si tout est correct.
  function validateStep(n) {
    const section = steps[n - 1];
    const fields = [...section.querySelectorAll("[data-validate]")].filter((el) => !el.disabled);
    let firstInvalid = null;
    fields.forEach((el) => {
      if (!checkField(el) && !firstInvalid) firstInvalid = el;
    });
    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
  }

  // Une fois une erreur affichée, elle disparaît dès que le champ devient correct.
  form.addEventListener("input", (e) => {
    const el = e.target;
    if (el.matches("[data-validate]") && el.getAttribute("aria-invalid") === "true") checkField(el);
  });
  form.addEventListener("change", (e) => {
    const el = e.target;
    if (el.matches("[data-validate]") && el.getAttribute("aria-invalid") === "true") checkField(el);
  });

  /* ---------- Champs « Autre, précisez » ---------- */
  form.querySelectorAll("[data-reveals]").forEach((trigger) => {
    const wrap = document.getElementById(trigger.dataset.reveals);
    const input = wrap.querySelector("input");

    const update = () => {
      const show =
        trigger.type === "checkbox"
          ? trigger.checked
          : trigger.value === trigger.dataset.revealWhen;
      wrap.hidden = !show;
      input.disabled = !show; // un champ désactivé n'est ni validé ni envoyé
      if (!show) {
        input.value = "";
        setError(input, "");
      }
    };

    trigger.addEventListener("change", update);
    update();
  });

  // La date de naissance ne peut pas être dans le futur
  const today = new Date();
  document.getElementById("naissance").max = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  /* ---------- Navigation entre les étapes ---------- */
  function goTo(n, { initial = false } = {}) {
    current = n;
    steps.forEach((s, i) => (s.hidden = i !== n - 1));

    progressBar.style.width = (n / TOTAL_STEPS) * 100 + "%";
    progressTrack.setAttribute("aria-valuenow", String(n));
    progressText.textContent = n + " / " + TOTAL_STEPS;

    if (n === 3) {
      buildRecap();
      returnToRecap = false;
    }

    if (initial) return; // au chargement de la page, on ne déplace ni l'écran ni le focus

    // Remonter en haut et placer le focus sur le titre (utile au clavier et aux lecteurs d'écran)
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    steps[n - 1].querySelector(".step-title").focus({ preventScroll: true });
  }

  form.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (btn) {
      if (btn.dataset.action === "next") {
        if (!validateStep(current)) return;
        goTo(returnToRecap ? 3 : current + 1);
      } else if (btn.dataset.action === "back") {
        returnToRecap = false;
        goTo(current - 1);
      }
      return;
    }

    const edit = e.target.closest("[data-goto]");
    if (edit) {
      returnToRecap = true;
      goTo(Number(edit.dataset.goto));
    }
  });

  /* ---------- Récapitulatif ---------- */
  function collect() {
    const data = {};
    new FormData(form).forEach((value, key) => {
      if (key === "participation") {
        (data.participation = data.participation || []).push(value);
      } else {
        data[key] = value;
      }
    });
    if (!data.participation) data.participation = [];
    data.newsletter = form.elements.newsletter.checked;
    return data;
  }

  function formatDate(iso) {
    const d = new Date(iso + "T00:00:00");
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  }

  function buildRecap() {
    const d = collect();

    const situation = d.situation === "Autre" ? d.situationAutre : d.situation;
    const connu = d.connu === "Autre" ? d.connuAutre : d.connu;
    const participation = (d.participation || [])
      .map((p) => (p === "Autre" && d.participationAutre ? "Autre : " + d.participationAutre : p))
      .join("\n");

    const groups = [
      {
        title: "Vos informations",
        step: 1,
        rows: [
          ["Prénom", d.prenom],
          ["Nom", d.nom],
          ["Date de naissance", d.naissance ? formatDate(d.naissance) : ""],
          ["Situation actuelle", situation],
          ["Adresse e-mail", d.email],
          ["Téléphone", d.telephone],
          ["Adresse", [d.adresse, [d.cp, d.ville].filter(Boolean).join(" ")].filter(Boolean).join("\n")],
        ],
      },
      {
        title: "Votre démarche",
        step: 2,
        rows: [
          ["Motivation", d.motivation],
          ["Comment avez-vous connu l'ACCA ?", connu],
          ["Participation souhaitée", participation],
        ],
      },
      {
        title: "Engagements",
        step: 2,
        rows: [
          ["Statuts de l'ACCA", d.accepteStatuts ? "Acceptés" : ""],
          ["Droits civiques", d.droitsCiviques ? "Déclarés" : ""],
          ["Traitement des données", d.consentDonnees ? "Accord donné" : ""],
          ["Actualités de l'ACCA", d.newsletter ? "Oui" : "Non"],
        ],
      },
    ];

    recapBox.replaceChildren();

    groups.forEach((g) => {
      const group = document.createElement("section");
      group.className = "recap-group";

      const head = document.createElement("div");
      head.className = "recap-head";
      const h3 = document.createElement("h3");
      h3.textContent = g.title;
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "link-btn";
      edit.dataset.goto = String(g.step);
      edit.textContent = "Modifier";
      edit.setAttribute("aria-label", "Modifier : " + g.title);
      head.append(h3, edit);

      const dl = document.createElement("dl");
      g.rows.forEach(([label, value]) => {
        const row = document.createElement("div");
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        // textContent : ce que la personne a tapé n'est jamais interprété comme du code
        if (value) {
          dd.textContent = value;
        } else {
          dd.textContent = "Non renseigné";
          dd.className = "empty";
        }
        row.append(dt, dd);
        dl.append(row);
      });

      group.append(head, dl);
      recapBox.append(group);
    });
  }

  /* ---------- Envoi ---------- */
  function showSubmitError(message) {
    const errorBox = document.getElementById("submitError");
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    // Sécurité : on revalide tout avant l'envoi
    for (let n = 1; n <= 2; n++) {
      if (!validateStep(n)) {
        goTo(n);
        validateStep(n);
        return;
      }
    }

    submitBtn.disabled = true;
    const original = submitBtn.innerHTML;
    submitBtn.textContent = "Envoi en cours…";
    document.getElementById("submitError").hidden = true;

    const data = collect();
    data.formElapsedMs = Date.now() - formStartedAt;

    let result = null;
    try {
      const response = await fetch("/api/demandes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      result = await response.json().catch(() => null);
    } catch (error) {
      console.error("Échec de l'enregistrement de la demande.", error);
      submitBtn.disabled = false;
      submitBtn.innerHTML = original;
      showSubmitError(
        "Impossible de confirmer l'enregistrement. Aucune confirmation n'a été donnée ; veuillez réessayer plus tard."
      );
      return;
    }

    if (result && result.ok) {
      showSuccess(data.email, result.confirmationSent);
      return;
    }

    submitBtn.disabled = false;
    submitBtn.innerHTML = original;
    showSubmitError(
      result && result.message ? result.message : "La demande n'a pas été enregistrée. Veuillez réessayer."
    );
  });

  function showSuccess(email, confirmationSent) {
    const contactLink = document.querySelector(".site-footer [data-email]");
    const contact = contactLink ? contactLink.textContent.trim() : "";
    document.getElementById("successEmail").textContent = email;
    document.getElementById("successMessage").textContent = confirmationSent
      ? "Votre demande sera examinée sous 72 h maximum. Un e-mail de confirmation a été envoyé à " +
        email +
        ". Vérifiez aussi vos courriers indésirables (Spam)."
      : "Votre demande est bien enregistrée, mais l'e-mail de confirmation n'a pas pu être envoyé." +
        (contact ? " Pour toute question, écrivez à " + contact + "." : "");

    form.hidden = true;
    document.getElementById("progress").hidden = true;

    const success = document.getElementById("success");
    success.hidden = false;
    window.scrollTo({ top: 0 });
    document.getElementById("success-title").focus({ preventScroll: true });
  }

  goTo(1, { initial: true });
})();
