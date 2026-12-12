import { useEffect, useLayoutEffect, useState } from 'react';
import { requestPraxis } from '../web/praxis/http.js';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { date, labels, records, type Application } from './Overview';

interface Activity {
  event_at: string;
  new_status: string;
}
interface Timeline {
  truncated: boolean;
  rows: { item: Application; event: Activity }[];
}

async function timeline(): Promise<Timeline> {
  const items = await records();
  const histories = await Promise.all(items.slice(0, 10).map(async item => {
    const path = '/api/praxis/v1/applications/' + encodeURIComponent(item.id) + '/events';
    const data: { items: Activity[] } = await requestPraxis(path);
    return data.items.map(event => ({ item, event }));
  }));
  return {
    truncated: items.length > 10,
    rows: histories.flat().sort((a, b) => b.event.event_at.localeCompare(a.event.event_at)),
  };
}

export function History({ section, fail }: { section: HTMLElement; fail: (error: unknown) => void }) {
  const [data, setData] = useState<Timeline>();
  useEffect(() => { void timeline().then(setData, fail); }, [fail]);
  useLayoutEffect(() => { if (data) settle(section); }, [data, section]);
  return <>
    <h2 className="praxis-heading">Histórico de candidaturas</h2>
    {data?.truncated && <p className="control-hint">Atividade das 10 candidaturas com numeração mais recente.</p>}
    {data && (data.rows.length === 0 ? <p>Nenhuma atividade registrada.</p> :
      <ol className="praxis-timeline">
        {data.rows.map(({ item, event }, index) => <li key={index}>
          <span>{date(event.event_at) + ' · ' + (labels[event.new_status] || 'Atualização')}</span>
          <a href={'?view=applications&app=' + encodeURIComponent(item.id)}>{String(item.reference_number).padStart(3, '0') + ' · ' + item.role}</a>
        </li>)}
      </ol>)}
  </>;
}
