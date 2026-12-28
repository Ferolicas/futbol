const ESPN_LIGA = (n) => `https://a.espncdn.com/i/teamlogos/leagues/500/${n}.png`;
const ESPN_ICONO = (n) => `https://a.espncdn.com/redesign/assets/img/icons/${n}.png`;
// Selector de deporte. Cada deporte tiene sus propios datos, modelos y reglas; el menor usa los del mayor salvo que se diga otra cosa.
export const DEPORTES = [
  { id: 'nba', nombre: 'NBA', logo: ESPN_LIGA('nba') },
  { id: 'ncaab', nombre: 'NCAAB', logo: ESPN_ICONO('NCAASports_MensBasketball') },
  { id: 'futbol', nombre: 'Fútbol', logo: ESPN_ICONO('ESPN-icon-soccer') },
  { id: 'nfl', nombre: 'NFL', logo: ESPN_LIGA('nfl') },
  { id: 'ncaaf', nombre: 'NCAAF', logo: ESPN_ICONO('NCAASports_Football') },
  { id: 'nhl', nombre: 'NHL', logo: ESPN_LIGA('nhl') },
  { id: 'ncaah', nombre: 'NCAAH', logo: ESPN_ICONO('ESPN-icon-hockey') },
  { id: 'mlb', nombre: 'MLB', logo: ESPN_LIGA('mlb') },
  { id: 'ncaabe', nombre: 'NCAA Béisbol', logo: ESPN_ICONO('ESPN-icon-baseball') },
  { id: 'milb', nombre: 'MiLB', logo: null },
];
