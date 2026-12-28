// Competiciones de fútbol que entran en PRO (id de API-Sports). El grupo sirve para la pantalla y las reglas.
//   liga: ligas masculinas · copa: copas y supercopas nacionales masculinas · femenino: ligas y copas femeninas
//   seleccion: selecciones absolutas masculinas y Juegos Olímpicos · seleccion_f: selecciones femeninas
//   club_int: competiciones internacionales de clubes
const g = (grupo, ids) => ids.map((id) => ({ id, grupo }));

export const COMPETICIONES = [
  ...g('liga', [
    140, 141, 39, 40, 41, 42, 135, 136, 78, 79, 61, 62, // España, Inglaterra (hasta League Two), Italia, Alemania, Francia
    94, 88, 144, 179, 203, 207, 103, 113, 106, 345, 210, 333, 235, 283, // Europa, solo primera
    128, 129, 71, 72, 239, 240, // Argentina, Brasil y Colombia: primera y segunda
    268, 265, 242, 299, 344, 281, 250, 262, 253, // Uruguay, Chile, Ecuador, Venezuela, Bolivia, Perú, Paraguay, México, EE. UU.
    307, 98, 292, 169, 188, 955, // Arabia Saudí, Japón, Corea, China, Australia, Nueva Zelanda
  ]),
  ...g('copa', [
    143, 556, 735, 45, 46, 47, 48, 528, 137, 547, 81, 529, 66, 526, 96, 97, 550, 90, 543, 147, 519, 181, 182, 185,
    206, 551, 209, 105, 1215, 115, 108, 727, 347, 212, 335, 237, 663, 285, 555,
    130, 810, 517, 73, 632, 241, 713, 930, 842, 1212, 267, 527, 1220, 917, 853, 1113, 1181, 964, 503, 1232, 501, 961, 857, 257,
    504, 826, 101, 102, 548, 294, 171, 972, 874, 1127,
  ]),
  ...g('femenino', [
    44, 699, 698, 697, 142, 139, 1171, 1198, 82, 1034, 947, 1137, 64, 948, 91, 1190, 146, 739, 725, 915, 549, 736, 737,
    1033, 669, 649, 1233, 728, 74, 1229, 712, 673, 254, 641, 1227, 854, 660, 190,
  ]),
  ...g('seleccion', [
    1, 4, 9, 5, 536, 22, 6, 7, 19, 10, 23, 25, 806, 860, 903, 913, 916, 1008, 1169, 1207, 1222,
    30, 31, 32, 33, 34, 35, 36, 37, 858, 1163, 1060, 1105, 480,
  ]),
  ...g('seleccion_f', [8, 666, 743, 880, 894, 897, 904, 922, 926, 927, 1040, 1046, 1057, 1083, 1188, 1206, 524, 882, 1047]),
  ...g('club_int', [2, 3, 848, 531, 525, 1191, 11, 13, 541, 949, 16, 772, 885, 1136, 17, 18, 1132, 27, 1214, 15, 1168, 1186, 1217]),
];

// Las que salen de ESPN (futbol-espn.mjs), con su nombre allí: calendario, directo, alineaciones, clasificación y lo que hace cada equipo y cada jugador. No se piden a API-Sports. Las demás no están en ESPN.
// PRINCIPALES: las que publican todos los indicadores (xG, xGOT, xA, ocasiones, toques…).
const PRINCIPALES = { 39: 'eng.1', 140: 'esp.1', 135: 'ita.1', 78: 'ger.1', 61: 'fra.1', 40: 'eng.2', 2: 'uefa.champions', 3: 'uefa.europa', 848: 'uefa.europa.conf', 128: 'arg.1', 71: 'bra.1', 262: 'mex.1', 253: 'usa.1', 13: 'conmebol.libertadores', 143: 'esp.copa_del_rey', 45: 'eng.fa', 48: 'eng.league_cup' };
export const LIGAS_ESPN = { ...PRINCIPALES,
  141: 'esp.2', 41: 'eng.3', 42: 'eng.4', 136: 'ita.2', 79: 'ger.2', 62: 'fra.2', 94: 'por.1', 88: 'ned.1', 144: 'bel.1', 179: 'sco.1',
  203: 'tur.1', 103: 'nor.1', 113: 'swe.1', 235: 'rus.1', 129: 'arg.2', 72: 'bra.2', 239: 'col.1', 268: 'uru.1', 265: 'chi.1', 242: 'ecu.1',
  299: 'ven.1', 344: 'bol.1', 281: 'per.1', 250: 'par.1', 307: 'ksa.1', 98: 'jpn.1', 169: 'chn.1', 188: 'aus.1', 556: 'esp.super_cup', 46: 'eng.trophy',
  528: 'eng.charity', 137: 'ita.coppa_italia', 547: 'ita.super_cup', 81: 'ger.dfb_pokal', 529: 'ger.super_cup', 66: 'fra.coupe_de_france', 526: 'fra.super_cup', 96: 'por.taca.portugal', 90: 'ned.cup', 543: 'ned.supercup',
  181: 'sco.tennents', 182: 'sco.challenge', 185: 'sco.cis', 130: 'arg.copa', 810: 'arg.supercopa', 517: 'arg.trofeo_de_la_campeones', 73: 'bra.copa_do_brazil', 632: 'bra.supercopa_do_brazil', 241: 'col.copa', 713: 'col.superliga',
  267: 'chi.copa_chi', 527: 'chi.super_cup', 964: 'bol.copa', 961: 'par.1.supercopa', 857: 'mex.campeon', 257: 'usa.open', 504: 'ksa.kings.cup', 44: 'eng.w.1', 698: 'eng.w.fa', 697: 'eng.w.league_cup',
  142: 'esp.w.1', 64: 'fra.w.1', 91: 'ned.w.1', 254: 'usa.nwsl', 641: 'usa.nwsl.cup', 673: 'mex.w.1', 190: 'aus.w.1', 1: 'fifa.world', 4: 'uefa.euro', 9: 'conmebol.america',
  5: 'uefa.nations', 536: 'concacaf.nations.league', 22: 'concacaf.gold', 6: 'caf.nations', 7: 'afc.asian.cup', 19: 'caf.championship', 10: 'fifa.friendly', 25: 'global.gulf_cup', 913: 'global.finalissima', 30: 'fifa.worldq.afc',
  31: 'fifa.worldq.concacaf', 32: 'fifa.worldq.uefa', 33: 'fifa.worldq.ofc', 34: 'fifa.worldq.conmebol', 35: 'afc.cupq', 36: 'caf.nations_qual', 37: 'fifa.wcq.ply', 858: 'concacaf.gold_qual', 480: 'fifa.olympics', 8: 'fifa.wwc',
  666: 'fifa.friendly.w', 743: 'uefa.weuro', 880: 'fifa.wworldq.uefa', 897: 'afc.w.asian.cup', 904: 'fifa.shebelieves', 922: 'caf.w.nations', 926: 'conmebol.america.femenina', 1040: 'uefa.w.nations', 1057: 'concacaf.w.gold', 524: 'fifa.w.olympics',
  927: 'concacaf.womens.championship', 531: 'uefa.super_cup', 525: 'uefa.wchampions', 1191: 'uefa.w.europa', 11: 'conmebol.sudamericana', 541: 'conmebol.recopa', 16: 'concacaf.champions', 772: 'concacaf.leagues.cup', 885: 'campeones.cup', 17: 'afc.champions',
  18: 'afc.cup', 1136: 'concacaf.w.champions_cup', 15: 'fifa.cwc', 1168: 'fifa.intercontinental_cup', 1217: 'fifa.w.champions_cup',
};
export const DE_ESPN = new Set(Object.keys(LIGAS_ESPN).map(Number)); export const CON_TODO = new Set(Object.keys(PRINCIPALES).map(Number));
// Las previas y las eliminatorias de ascenso y descenso, que en ESPN van aparte y aquí son de la misma competición.
export const TAMBIEN = { 2: ['uefa.champions_qual'], 3: ['uefa.europa_qual'], 848: ['uefa.europa.conf_qual'], 525: ['uefa.wchampions_qual'], 45: ['eng.fa_qual'], 181: ['sco.tennents_qual'], 17: ['afc.champions_qual'], 18: ['afc.cup_qual'], 16: ['concacaf.champions_cup'], 1168: ['fifa.intercontinental.cup'],
  78: ['ger.playoff.relegation'], 79: ['ger.2.promotion.relegation'], 61: ['fra.1.promotion.relegation'], 94: ['por.1.promotion.relegation'], 144: ['bel.promotion.relegation'], 88: ['ned.playoff.relegation'], 179: ['sco.1.promotion.relegation'], 103: ['nor.1.promotion.relegation'], 113: ['swe.1.promotion.relegation'], 235: ['rus.1.promotion.relegation'], 265: ['chi.1.promotion.relegation'], 169: ['chn.1.promotion.relegation'], 344: ['bol.ply.rel'], 44: ['eng.w.promotion.relegation'] };

export const IDS_COMPETICIONES = new Set(COMPETICIONES.map((c) => c.id));
export const GRUPO_DE = new Map(COMPETICIONES.map((c) => [c.id, c.grupo]));
