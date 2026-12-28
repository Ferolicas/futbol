// Baloncesto: quién se espera que juegue. De los que están disponibles, cada uno cuenta por la parte de sus últimos partidos disponibles en los que salió a la pista: 1 el titular, aunque vuelva hoy de una lesión o llegue de otro equipo, y casi 0 el suplente que se queda en el banquillo. Lógica pura.
const ULTIMOS = 5;
export function seguirDisponibles() {
  const de = new Map();
  return {
    // Suma los que estaban disponibles en un partido. banquillo: estaba y el entrenador no lo sacó.
    apunta(d, filas) { for (const f of filas) { const x = de.get(f.jugador) ?? { salio: [] }; x.salio.push(f.banquillo ? 0 : 1); if (x.salio.length > ULTIMOS) x.salio.shift(); x.d = d; x.equipo = f.equipo; de.set(f.jugador, x); } },
    saldra: (id) => { const s = de.get(id)?.salio; return s ? s.reduce((a, b) => a + b, 0) / s.length : 0; },
    // Los que se dan por disponibles hoy en un equipo de la NBA: los de su plantilla que no están fuera y lo han estado en los últimos días, en este equipo o en otro, o acaban de salir de la lista de lesionados. plantel: { fuera, vuelven, plantilla }.
    hoy(equipo, d, { fuera = new Set(), vuelven = new Set(), plantilla = new Map() } = {}) { return new Set([...de].filter(([id, x]) => !fuera.has(id) && (plantilla.has(id) ? plantilla.get(id) : x.equipo) === equipo && (d - x.d <= RECIENTE || vuelven.has(id))).map(([id]) => id)); },
  };
}
const RECIENTE = 14; // días
