// Page de la carte de membre, côté adhérent (lien « #cle=… ») : photo et téléchargement.
// Chargé dans l'en-tête : la mention « Membre de l'ACCA » est masquée avant l'affichage,
// elle n'est que pour qui scanne le QR code.
(() => {
  "use strict";

  // La clé n'est jamais envoyée au serveur dans l'adresse : seulement avec une modification.
  const key = /^#cle=([\w-]+)$/.exec(location.hash);
  if (!key) return;
  document.documentElement.classList.add("carte-adherent");
  document.addEventListener("DOMContentLoaded", () => start(key[1]));

  function start(cle) {
    const $ = (id) => document.getElementById(id);
    if (!$("photoTools")) return;

    const url = location.pathname + "/photo";
    const input = $("photoInput");
    const error = $("photoError");
    const buttons = ["photoAdd", "photoChange", "photoRemove"].map($).filter(Boolean);
    buttons.forEach((b) => (b.hidden = false));
    $("photoTools").hidden = false;
    if ($("cardActions")) $("cardActions").hidden = false;

    function showError(message) {
      error.textContent = message || "";
      error.hidden = !message;
    }

    function busy(on) {
      buttons.forEach((b) => (b.disabled = on));
    }

    // data: plutôt que blob: — la politique de sécurité du site n'autorise que ces images.
    function readImage(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Image illisible."));
        reader.onload = () => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("Ce format d'image n'est pas pris en charge."));
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    // Recadrage 3:4 (un peu au-dessus du centre, là où est le visage), 450 × 600, JPEG.
    async function toJpeg(file) {
      const img = await readImage(file);
      const ratio = 3 / 4;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      let sx = 0;
      let sy = 0;
      if (sw / sh > ratio) {
        sw = sh * ratio;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = sw / ratio;
        sy = (img.naturalHeight - sh) * 0.3;
      }
      const canvas = document.createElement("canvas");
      canvas.width = 450;
      canvas.height = 600;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Image illisible."))), "image/jpeg", 0.85)
      );
    }

    async function send(method, body) {
      const headers = { "X-Cle-Photo": cle };
      if (body) headers["Content-Type"] = "image/jpeg";
      let response;
      try {
        response = await fetch(url, { method, headers, body, credentials: "same-origin" });
      } catch {
        throw new Error("Connexion impossible.");
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error((data && data.message) || "Une erreur est survenue.");
    }

    async function run(task) {
      showError("");
      busy(true);
      try {
        await task();
        location.reload();
      } catch (e) {
        showError(e.message);
        busy(false);
      }
    }

    ["photoAdd", "photoChange"].map($).forEach((b) => b && b.addEventListener("click", () => input.click()));

    input.addEventListener("change", () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) return showError("Choisissez une image.");
      if (file.size > 25 * 1024 * 1024) return showError("Image trop lourde.");
      run(async () => send("POST", await toJpeg(file)));
    });

    const remove = $("photoRemove");
    if (remove) {
      remove.addEventListener("click", () => {
        if (confirm("Retirer la photo ?")) run(() => send("DELETE"));
      });
    }
  }
})();
