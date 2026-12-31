import { CARRIER_OPTIONS, type Carrier } from '../types/catalog';

interface CarrierSheetProps {
  open: boolean;
  selectedCarrier: Carrier | null;
  onSelect: (carrier: Carrier | null) => void;
  onClose: () => void;
}

export function CarrierSheet({ open, selectedCarrier, onSelect, onClose }: CarrierSheetProps) {
  if (!open) return null;

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="carrier-sheet-title"
      data-testid="carrier-sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel">
        <div className="sheet-handle" aria-hidden="true" />
        <h2 id="carrier-sheet-title" className="sheet-title">
          어떤 통신사를 쓰시나요?
        </h2>
        <p className="sheet-subtitle">
          선택한 통신사는 이 기기에 기억해 두고, 제휴 할인까지 함께 비교해 드려요.
        </p>

        <div className="carrier-option-list">
          {CARRIER_OPTIONS.map((option) => {
            const optionCarrier: Carrier | null = option.id === 'NONE' ? null : option.id;
            const isSelected = selectedCarrier === optionCarrier;
            return (
              <button
                key={option.id}
                type="button"
                className={`carrier-option${isSelected ? ' is-selected' : ''}`}
                data-testid={`carrier-option-${option.id}`}
                onClick={() => onSelect(optionCarrier)}
              >
                <div>
                  <div className="carrier-option-label">{option.label}</div>
                  <div className="carrier-option-desc">{option.description}</div>
                </div>
                {isSelected && <span className="carrier-check">선택됨</span>}
              </button>
            );
          })}
        </div>

        <button type="button" className="secondary-btn" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}
