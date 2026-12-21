import assert from "node:assert/strict";
import test from "node:test";
import { validBirthDate, validEmail, validateApplication } from "../src/validation.js";

const NOW = new Date("2026-11-16T12:00:00Z");

function application(overrides = {}) {
  return {
    prenom: "Aïcha",
    nom: "Test",
    naissance: "2000-01-01",
    situation: "",
    email: "Test@Example.fr",
    telephone: "06 12 34 56 78",
    adresse: "10 rue du Test",
    cp: "06000",
    ville: "Nice",
    motivation: "Je souhaite rejoindre l'association.",
    connu: "",
    participation: [],
    accepteStatuts: "on",
    droitsCiviques: "on",
    consentDonnees: "on",
    newsletter: false,
    ...overrides,
  };
}

test("accepte une demande complète et met l'e-mail en minuscules", () => {
  const result = validateApplication(application(), NOW);
  assert.equal(result.ok, true);
  assert.equal(result.data.email, "test@example.fr");
});

test("accepte un code postal étranger alphanumérique", () => {
  assert.equal(validateApplication(application({ cp: "SW1A 1AA" }), NOW).ok, true);
});

test("refuse une personne de moins de 18 ans", () => {
  const result = validateApplication(application({ naissance: "2009-11-17" }), NOW);
  assert.equal(result.ok, false);
  assert.match(result.message, /18 ans/);
});

test("compte l'âge au jour près, à l'heure de Paris", () => {
  assert.equal(validBirthDate("2008-11-16", NOW), true);
  assert.equal(validBirthDate("2008-11-17", NOW), false);
  // 23 h 30 à Paris le 16 = 22 h 30 UTC le 16 : toujours le 16 à Paris.
  assert.equal(validBirthDate("2008-11-16", new Date("2026-11-16T22:30:00Z")), true);
});

test("refuse une date impossible", () => {
  assert.equal(validBirthDate("2000-02-30", NOW), false);
  assert.equal(validBirthDate("01/01/2000", NOW), false);
});

test("refuse les adresses e-mail mal formées", () => {
  assert.equal(validEmail("pas-un-email"), false);
  assert.equal(validEmail("a..b@example.fr"), false);
  assert.equal(validEmail("a@example"), false);
  assert.equal(validEmail("prenom.nom+acca@exemple.fr"), true);
});

test("exige la déclaration sur les droits civiques", () => {
  const result = validateApplication(application({ droitsCiviques: false }), NOW);
  assert.equal(result.ok, false);
  assert.match(result.message, /droits civiques/);
});

test("exige l'accord sur les données", () => {
  const result = validateApplication(application({ consentDonnees: undefined }), NOW);
  assert.equal(result.ok, false);
  assert.match(result.message, /accord/);
});

test("exige la précision quand « Autre » est choisi", () => {
  const result = validateApplication(application({ situation: "Autre" }), NOW);
  assert.equal(result.ok, false);
  assert.match(result.message, /Précisez votre situation/);
});

test("ignore la précision quand « Autre » n'est pas choisi", () => {
  const result = validateApplication(
    application({ situation: "Salarié(e)", situationAutre: "texte oublié" }),
    NOW
  );
  assert.equal(result.ok, true);
  assert.equal(result.data.situationAutre, "");
});

test("refuse une participation inventée", () => {
  const result = validateApplication(application({ participation: ["Pirater le site"] }), NOW);
  assert.equal(result.ok, false);
});

test("dédoublonne les participations", () => {
  const result = validateApplication(application({ participation: ["Bénévolat", "Bénévolat"] }), NOW);
  assert.deepEqual(result.data.participation, ["Bénévolat"]);
});

test("refuse un corps qui n'est pas un objet", () => {
  assert.equal(validateApplication(null, NOW).ok, false);
  assert.equal(validateApplication([], NOW).ok, false);
});
