import { RESOURCES, type Resource, type ResourceCount } from '@catan-online/engine';
import { RESOURCE_LABEL } from '../game/labels';
import { ResourceBadge } from './BoardIcons';

/** Kaartje met icoon + aantal. */
export function ResourceChip({ resource, count, dim }: { resource: Resource; count: number; dim?: boolean }) {
  return (
    <span className={`chip chip-${resource}${dim ? ' dim' : ''}`} title={RESOURCE_LABEL[resource]}>
      <ResourceBadge resource={resource} size={18} plain />
      <span className="chip-count">{count}</span>
    </span>
  );
}

interface StepperProps {
  value: ResourceCount;
  onChange: (next: ResourceCount) => void;
  /** Maximum per grondstof (bijv. wat je in je hand hebt). */
  max?: Partial<ResourceCount>;
  label?: string;
}

/** Rij met +/- per grondstof. */
export function ResourceStepper({ value, onChange, max, label }: StepperProps) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      {RESOURCES.map((r) => {
        const limit = max?.[r] ?? 19;
        return (
          <div key={r} className="stepper-item">
            <button
              type="button"
              aria-label={`${RESOURCE_LABEL[r]} plus`}
              disabled={value[r] >= limit}
              onClick={() => onChange({ ...value, [r]: value[r] + 1 })}
            >
              +
            </button>
            <ResourceChip resource={r} count={value[r]} dim={value[r] === 0} />
            <button
              type="button"
              aria-label={`${RESOURCE_LABEL[r]} min`}
              disabled={value[r] <= 0}
              onClick={() => onChange({ ...value, [r]: value[r] - 1 })}
            >
              −
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Kies één grondstof uit vijf knoppen. */
export function ResourceButtons({
  onPick,
  disabled,
}: {
  onPick: (r: Resource) => void;
  disabled?: (r: Resource) => boolean;
}) {
  return (
    <div className="resource-buttons">
      {RESOURCES.map((r) => (
        <button key={r} type="button" disabled={disabled?.(r)} onClick={() => onPick(r)}>
          <ResourceBadge resource={r} size={18} plain /> {RESOURCE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}
