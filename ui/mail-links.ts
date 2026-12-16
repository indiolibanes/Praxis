import { requestPraxis } from './http';
import { linkBase } from '../src/domain/mail-link-contract';

export type Access = 'reader' | 'writer' | undefined;
export type Link = {linkId:string; revision:number} & ({merged:true;applicationId?:never;recorded?:never} | {merged?:false;applicationId:string;recorded:number});
export function api<T = unknown>(path:string, data?:unknown, method='POST') {
  return requestPraxis<T>(linkBase+path,data === undefined ? {} : {
    method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
  });
}
export function remove(link:Link) {
  return api('links/'+link.linkId,{revision:link.revision,confirmed:true},'DELETE');
}
const language = new URLSearchParams(location.search).get('lang') ?? document.documentElement.lang;
export const locale = language === 'en' || language === 'it' ? language : 'pt-BR';
export const tr = (pt:string,en:string,it:string) => locale === 'en' ? en : locale === 'it' ? it : pt;
export const title = tr('Retornos por e-mail','Email replies','Risposte via email');
export const readOnly = tr('Acesso somente para leitura. Você não pode vincular mensagens.',
  'Read-only access. You cannot link messages.','Accesso in sola lettura. Non puoi collegare messaggi.');
export const unlink = tr('Desvincular','Unlink','Scollega');
export const warning = tr('O histórico confirmado será mantido.','Confirmed history will remain.','La cronologia confermata verrà mantenuta.');
export const cancel = tr('Cancelar','Cancel','Annulla');
export const confirm = tr('Confirmar','Confirm','Conferma');
export const recorded = tr('Retorno registrado','Reply recorded','Risposta registrata');
export const failure = tr('Não foi possível concluir. Atualize para conferir antes de tentar novamente.',
  'Could not complete. Refresh to check before trying again.','Operazione non riuscita. Aggiorna prima di riprovare.');
