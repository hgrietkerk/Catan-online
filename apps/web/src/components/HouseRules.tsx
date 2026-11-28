import type { GameConfig } from '@catan-online/engine';
import { DISCARD_LIMIT_OPTIONS, VICTORY_POINT_OPTIONS } from '@catan-online/protocol';

export interface HouseRulesValue {
  victoryPoints: number;
  discardLimit: number;
  friendlyRobber: boolean;
}

export const DEFAULT_RULES: HouseRulesValue = { victoryPoints: 10, discardLimit: 7, friendlyRobber: false };

/** Invoervelden voor de huisregels (lobby en hot seat). Zonder `onChange`: alleen tonen. */
export function HouseRules({ value, onChange }: { value: HouseRulesValue; onChange?: (next: Partial<HouseRulesValue>) => void }) {
  if (!onChange) {
    return (
      <ul className="rules-list">
        <li>Spel tot {value.victoryPoints} punten</li>
        <li>Afleggen bij een 7 vanaf {value.discardLimit + 1} kaarten</li>
        <li>Vriendelijke rover: {value.friendlyRobber ? 'aan' : 'uit'}</li>
      </ul>
    );
  }
  return (
    <div className="rules-fields">
      <label className="field-inline">
        Spel tot
        <select value={value.victoryPoints} onChange={(e) => onChange({ victoryPoints: Number(e.target.value) })}>
          {VICTORY_POINT_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n} punten{n === 10 ? ' (standaard)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="field-inline">
        Afleggen bij een 7 vanaf
        <select value={value.discardLimit} onChange={(e) => onChange({ discardLimit: Number(e.target.value) })}>
          {DISCARD_LIMIT_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n + 1} kaarten{n === 7 ? ' (standaard)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={value.friendlyRobber} onChange={(e) => onChange({ friendlyRobber: e.target.checked })} />
        Vriendelijke rover
        <span className="muted small"> — niet naast spelers met minder dan 3 punten</span>
      </label>
    </div>
  );
}

/** Korte omschrijving van afwijkende huisregels, of `null` bij de standaardregels. */
export function describeRules(config: GameConfig): string | null {
  const parts: string[] = [];
  if (config.victoryPointsToWin !== 10) parts.push(`tot ${config.victoryPointsToWin} punten`);
  if (config.discardLimit !== 7) parts.push(`afleggen vanaf ${config.discardLimit + 1} kaarten`);
  if (config.friendlyRobber) parts.push('vriendelijke rover');
  return parts.length ? parts.join(' · ') : null;
}
