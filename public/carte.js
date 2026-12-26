// Page de la carte de membre : le navigateur propose d'imprimer ou d'enregistrer en PDF.
(() => {
  "use strict";
  const button = document.getElementById("printCard");
  if (button) button.addEventListener("click", () => window.print());
})();
