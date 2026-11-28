import { useState, type ReactNode } from 'react';

const KEY = 'eiland.infoTab';
type Tab = 'log' | 'stats' | 'dice';

function loadTab(): Tab {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'stats' || t === 'dice' ? t : 'log';
  } catch {
    return 'log';
  }
}

/** Logboek, statistieken en dobbelstenen in één blok met tabbladen (bespaart ruimte, zeker op mobiel). */
export function InfoTabs({ log, stats, dice }: { log: ReactNode; stats: ReactNode; dice: ReactNode }) {
  const [tab, setTab] = useState<Tab>(loadTab);
  const choose = (t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // alleen een gemak
    }
  };
  const tabs: [Tab, string][] = [
    ['log', 'Logboek'],
    ['stats', 'Statistieken'],
    ['dice', 'Dobbelstenen'],
  ];
  return (
    <section className="info-tabs">
      <div className="tabs" role="tablist" aria-label="Informatie">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => choose(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tab-body">
        {tab === 'log' ? log : tab === 'stats' ? stats : dice}
      </div>
    </section>
  );
}
