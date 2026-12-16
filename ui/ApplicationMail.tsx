import { useEffect, useRef, useState } from 'react';
import { api, cancel, confirm, failure, readOnly, recorded, remove, title, tr, unlink, warning, type Link } from './mail-links';

type Row = Link & {reference:string;available:number};
export function ApplicationMail({id,reader}:{id:string;reader:boolean}) {
  const [rows,list] = useState<Row[]>([]);
  const [selected,choose] = useState<Row>();
  const [error,report] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useRef(false);
  useEffect(()=>{
    if (reader) return;
    let live = true;
    async function load() {
      const result:Row[] = [];
      let cursor: string | null = '';
      do {
        const page: {items: Row[]; next: string | null} = await api('links?applicationId='+encodeURIComponent(id)+(cursor?'&cursor='+cursor:''));
        if (!live) return;
        result.push(...page.items);
        cursor = page.next;
      } while (cursor);
      list(result);
    }
    void load().catch(()=>{if (live) report(true);});
    return ()=>{live=false;};
  },[reader,id]);
  async function discard(row:Row) {
    if (pending.current) return;
    pending.current = true;
    report(false);
    try {
      await remove(row);
      list(rows.filter(item=>item!==row));
      choose(undefined);
      heading.current?.focus();
    } catch { report(true); }
    finally { pending.current=false; }
  }
  return <section data-application-mail="">
    <h3 ref={heading} tabIndex={-1}>{title}</h3>
    {reader && <p>{readOnly}</p>}
    {rows.map(row=><div key={row.linkId}>
      <p>{row.reference}{row.recorded ? ' · '+recorded : ''}
        {!row.available && tr(' · Caixa indisponível',' · Mailbox unavailable',' · Casella non disponibile')}</p>
      {selected===row ? <>
        <p>{warning}</p>
        <button type="button" autoFocus onClick={()=>{if (!pending.current) {choose(undefined);heading.current?.focus();}}}>{cancel}</button>
        <button type="button" onClick={()=>void discard(row)}>{confirm}</button>
      </> : <button type="button" disabled={!!selected} onClick={()=>choose(row)}>{unlink}</button>}
    </div>)}
    <p role="status">{error && failure}</p>
  </section>;
}
