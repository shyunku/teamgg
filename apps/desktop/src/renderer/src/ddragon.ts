// Riot Data Dragon images (allowed by the page CSP). The version is fixed until
// the home screen (#85.8) reads the current one from the backend.
const ddragonVersion = "16.23.1";

export function profileIconUrl(iconId: number): string {
  return `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/profileicon/${iconId}.png`;
}
