import { BEISPIEL, kennzahlen, minute } from "./daten.js";
import { feld } from "./feld.js";

const regler = document.querySelector("#minute");
const ausgabe = document.querySelector("#minute-text");
const setze = (id, wert) => { document.querySelector(id).textContent = wert; };

function zeige() {
  const m = Number(regler.value);
  const bis = BEISPIEL.aktionen.filter((a) => minute(a.t) <= m);
  const k = kennzahlen(bis);
  feld(document.querySelector("#feld"), { aktionen: bis, titel: `Aktionen des Beispielspielers bis zur ${m}. Minute` });
  ausgabe.textContent = `${m}. Minute`;
  setze("#z-ball", k.ballaktionen);
  setze("#z-pass", `${k.pass.ok}/${k.pass.alle}`);
  setze("#z-zwei", `${k.zweikampf.ok}/${k.zweikampf.alle}`);
  setze("#z-gewinn", k.gewinn);
  setze("#z-schuss", k.abschluss.alle);
}
regler.addEventListener("input", zeige);
zeige();
