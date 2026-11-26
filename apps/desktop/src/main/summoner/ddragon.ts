// Riot Data Dragon image URLs and Korean champion names. The renderer page may
// load images from ddragon.leagueoflegends.com only (CSP), so every icon URL is built here.

const cdn = "https://ddragon.leagueoflegends.com/cdn";

export interface DataDragon {
  readonly version: string;
  profileIcon(iconId: number): string;
  /** Square champion icon; championKey is the Data Dragon id such as "MonkeyKing". */
  championIcon(championKey: string): string;
  /** Wide champion art used behind match cards. */
  championTile(championKey: string): string;
  /** Data Dragon id of a numeric champion id, or the fallback when unknown. */
  championKey(championId: number, fallback: string): string;
  /** Korean champion name, or the fallback when unknown. */
  championName(championId: number, fallback: string): string;
  item(itemId: number): string | null;
  spell(spellId: number): string | null;
  /** Rune (perk) or rune tree (style) icon. */
  rune(id: number): string | null;
}

interface ChampionFile {
  data: Record<string, { id: string; key: string; name: string }>;
}
interface SpellFile {
  data: Record<string, { key: string; image: { full: string } }>;
}
type RuneFile = { id: number; icon: string; slots: { runes: { id: number; icon: string }[] }[] }[];

export type FetchJson = (url: string) => Promise<unknown>;

/**
 * Loads the champion, summoner spell and rune lists of one Data Dragon version.
 * A list that fails to load leaves its icons empty instead of failing the screen.
 */
export async function loadDataDragon(version: string, fetchJson: FetchJson): Promise<DataDragon> {
  const base = `${cdn}/${version}`;
  const [champions, spells, runes] = await Promise.all([
    fetchJson(`${base}/data/ko_KR/champion.json`).catch(() => null) as Promise<ChampionFile | null>,
    fetchJson(`${base}/data/ko_KR/summoner.json`).catch(() => null) as Promise<SpellFile | null>,
    fetchJson(`${base}/data/ko_KR/runesReforged.json`).catch(() => null) as Promise<RuneFile | null>,
  ]);

  const championById = new Map<number, { id: string; name: string }>();
  for (const champion of Object.values(champions?.data ?? {})) championById.set(Number(champion.key), { id: champion.id, name: champion.name });
  const spellImageById = new Map<number, string>();
  for (const spell of Object.values(spells?.data ?? {})) spellImageById.set(Number(spell.key), spell.image.full);
  const runeIconById = new Map<number, string>();
  for (const style of Array.isArray(runes) ? runes : []) {
    runeIconById.set(style.id, style.icon);
    for (const slot of style.slots) for (const rune of slot.runes) runeIconById.set(rune.id, rune.icon);
  }

  return {
    version,
    profileIcon: (iconId) => `${base}/img/profileicon/${iconId}.png`,
    championIcon: (championKey) => `${base}/img/champion/${championKey}.png`,
    championTile: (championKey) => `${cdn}/img/champion/tiles/${championKey}_0.jpg`,
    championKey: (championId, fallback) => championById.get(championId)?.id ?? fallback,
    championName: (championId, fallback) => championById.get(championId)?.name ?? fallback,
    item: (itemId) => (itemId > 0 ? `${base}/img/item/${itemId}.png` : null),
    spell: (spellId) => {
      const image = spellImageById.get(spellId);
      return image ? `${base}/img/spell/${image}` : null;
    },
    rune: (id) => {
      const icon = runeIconById.get(id);
      return icon ? `${cdn}/img/${icon}` : null;
    },
  };
}
