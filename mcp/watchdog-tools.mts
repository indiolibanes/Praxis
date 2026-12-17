import { validAccountId } from '../src/domain/accounts';
import { watchdogPrefix } from '../src/domain/watchdog/contract';
import { addDays, caseStates, fields, integer, localDay, subscriptionStates } from '../src/domain/watchdog/model';
import { settingsFor } from '../src/domain/watchdog/store';
import { watchdogApi } from '../web/praxis/watchdog-api.mjs';

import type { Database } from '../src/persistence-types';

type Field = {
  type: string | readonly string[];
  const?: boolean;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  pattern?: string;
  enum?: readonly string[];
};
type ObjectSchema = { type: 'object'; additionalProperties: false; properties: Record<string, Field>; required: string[] };
type Operation = [name: string, scope: string, description: string, input: ObjectSchema];
type Amount = { currency: string; minor: number };
type RecordView = Record<string, unknown> & {
  error?: string;
  amount?: Amount | null;
  receivedAmount?: Amount | null;
  previousAmount?: Amount | null;
  items?: RecordView[];
};
type Input = Record<string, unknown> & {
  offset?: number;
  days?: number;
  data: RecordView;
};
type Environment = { PRAXIS_MCP_WATCHDOG?: string; PRAXIS_APPLICATIONS_DB?: Database };
type Identity = { account: unknown; role: string };

export const financialRead = 'praxis:watchdog:read';
export const financialWrite = 'praxis:watchdog:write';

const schema = (properties: Record<string, Field>,required: string[] = []): ObjectSchema => ({type:'object',additionalProperties:false,properties,required});
const text = (maxLength: number) => ({type:'string',maxLength});
const id = {type:'string',pattern:'^[A-Za-z0-9_-]{12,80}$'};
const day = {type:'string',pattern:'^\\d{4}-\\d{2}-\\d{2}$'};
const revision = {type:'integer',minimum:1};
const confirmed = {type:'boolean',const:true};
const page = {type:'integer',minimum:0,maximum:10000};
const amount = schema({minor:{type:'integer',minimum:0,maximum:1_000_000_000},currency:{type:'string',pattern:'^[A-Z]{3}$'}},['minor','currency']);
const subscriptionFields = {
  name:text(120), category:text(80), plan:text(100), amount, status:{type:'string',enum:subscriptionStates},
  nextRenewalOn:day, trialEndOn:day, accessEndsOn:day, autoRenew:{type:['boolean','null']},
  intervalUnit:{type:'string',enum:['months','days']}, intervalCount:{type:'integer',minimum:1,maximum:3650},
  intent:{type:'string',enum:['undecided','keep','cancel']},
};
const caseFields = {
  kind:{type:'string',enum:['refund','cancellation','dispute']}, status:{type:'string',enum:caseStates}, amount,
  notifiedOn:day, deadlineOn:day, chargedAt:text(29), contactedAt:text(29), receivedAt:text(29), receivedAmount:amount,
};

const operations: Operation[] = [
  ['list_subscriptions',financialRead,'List private subscription summaries for this account.',schema({offset:page})],
  ['get_subscription',financialRead,'Read the core terms and timing of one subscription.',schema({id},['id'])],
  ['list_upcoming_renewals',financialRead,'Read the next posted and projected renewal dates for up to 90 days.',schema({days:{type:'integer',minimum:0,maximum:90},offset:page})],
  ['get_recurring_expenses_summary',financialRead,'Read separate totals for actual charges, projections, pending refunds and receipts.',schema({})],
  ['list_financial_alerts',financialRead,'List actionable renewal milestones for this account.',schema({offset:page})],
  ['list_refund_cases',financialRead,'List the status and financial outcome of cases, without correspondence.',schema({offset:page})],
  ['get_subscription_history',financialRead,'List recorded charges and price changes for the given subscription.',schema({id,offset:page},['id'])],
  ['create_subscription',financialWrite,'Save a subscription only after the user explicitly confirmed these facts. Reuse the same ID on retry.',schema({id,confirmed,data:schema(subscriptionFields,['name'])},['id','confirmed','data'])],
  ['update_subscription',financialWrite,'Save a user-confirmed change to subscription facts. Fetch the current revision first.',schema({id,revision,confirmed,data:schema(subscriptionFields)},['id','revision','confirmed','data'])],
  ['register_unexpected_charge',financialWrite,'Record an unexpected charge the user confirmed. Reuse the same ID on retry.',schema({id,confirmed,subscriptionId:id,amount,chargedAt:text(29)},['id','confirmed','subscriptionId','amount','chargedAt'])],
  ['create_refund_case',financialWrite,'Record a user-confirmed refund or cancellation case. This tool records facts supplied by the user.',schema({id,confirmed,subscriptionId:id,data:schema(caseFields,['kind'])},['id','confirmed','subscriptionId','data'])],
  ['update_refund_case',financialWrite,'Record a user-confirmed case update. A confirmed refund requires an actual amount received and timestamp.',schema({id,revision,confirmed,data:schema(caseFields)},['id','revision','confirmed','data'])],
];
const prefix = 'praxis_';
export const watchdogToolScopes = new Map(operations.map(([name,scope]) => [prefix+name,scope]));
export const watchdogDefinitions = operations.map(([name,scope,description,inputSchema]) => ({
  name:prefix+name,description,inputSchema,outputSchema:{type:'object' as const},
  annotations:{readOnlyHint:scope === financialRead,destructiveHint:false,idempotentHint:true,openWorldHint:false},
}));
const pick = (value: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter(key => Object.hasOwn(value,key)).map(key => [key,value[key]]));
const money = (value: Amount | null | undefined) => value && pick(value,['minor','currency']);
function subscriptionView(item: RecordView) {
  if (item.error) return item;
  return {...pick(item,['id','revision',...Object.keys(subscriptionFields)]),amount:money(item.amount)};
}
function refundView(item: RecordView) {
  if (item.error) return item;
  return {...pick(item,['id','revision','subscription_id',...Object.keys(caseFields)]),
    amount:money(item.amount),receivedAmount:money(item.receivedAmount)};
}
function paginate(items: unknown[],start = 0) {
  return {items:items.slice(start,start+50),next:items.length > start+50 ? start+50 : null};
}
function filterSummary(result: RecordView) {
  return result.error ? result : pick(result,[
    'today','monthlyEquivalent','unconfirmedRecurrence','windows','grossSpent','spentThisMonth','avoided','refunded','pending',
  ]);
}

function validate(value: unknown, definition: ObjectSchema): asserts value is Input {
  const input = fields(value,Object.keys(definition.properties)) as Record<string, unknown>;
  for (const key of definition.required ?? []) {
    if (!Object.hasOwn(input,key)) throw new TypeError('required_field');
  }
  for (const [key,value] of Object.entries(input)) {
    const property = definition.properties[key]!;
    if (property.type === 'object') validate(value,property as ObjectSchema);
    else if (property.const !== undefined && value !== property.const) throw new TypeError('confirmation_required');
    else if (property.type === 'integer') integer(value,property.minimum!,property.maximum ?? Number.MAX_SAFE_INTEGER-1);
    else if (property.type === 'string' && (typeof value !== 'string' || value.length > (property.maxLength ?? 80)
      || (property.pattern && !new RegExp(property.pattern).test(value)) || (property.enum && !property.enum.includes(value)))) {
      throw new TypeError('invalid_argument');
    } else if (Array.isArray(property.type) && value !== null && typeof value !== 'boolean') throw new TypeError('invalid_argument');
  }
}

export async function runWatchdogTool(env: Environment,identity: Identity | null,name: string,args: unknown,now = new Date()) {
  const definition = watchdogDefinitions.find(tool => tool.name === name);
  if (!definition || !identity || typeof identity.account !== 'string' || !validAccountId(identity.account) || !['owner','member'].includes(identity.role) ||
      env.PRAXIS_MCP_WATCHDOG !== 'true' || !env.PRAXIS_APPLICATIONS_DB) return {error:'watchdog_unavailable'};
  validate(args,definition.inputSchema);
  const input = args;
  const db = env.PRAXIS_APPLICATIONS_DB;
  const origin = 'https://praxis-mcp.horologiarius.com';
  async function call(path: string,method = 'GET',payload?: object): Promise<RecordView> {
    const request = new Request(origin+watchdogPrefix+path,{method,...(payload ? {
      headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(payload),
    } : {})});
    const result = await watchdogApi(request,{PRAXIS_DB:db,PRAXIS_WATCHDOG_ENABLED:'true'},identity as {account: string; role: string},path.split('?')[0]!,now);
    return result.json();
  }
  async function list(path: string,view: (item: RecordView) => object) {
    const result = await call(path);
    return result.error ? result : paginate(result.items!.map(view),input.offset);
  }
  function merge(current: RecordView,patch: RecordView) {
    const merged = {...current,...patch};
    for (const field of ['amount','receivedAmount'] as const) {
      const incoming = patch[field];
      const stored = current[field];
      if (incoming && stored && incoming.currency === stored.currency && incoming.minor === stored.minor) merged[field] = stored;
    }
    return merged;
  }
  async function writeRecord(resource: string,keys: string[],view: (item: RecordView) => object,method: 'POST' | 'PUT') {
    if (method === 'POST') return view(await call(resource,'POST',{
      id:input.id,...(input.subscriptionId ? {subscriptionId:input.subscriptionId} : {}),data:{...input.data,...(resource === 'subscriptions' ? {source:'mcp'} : {})},
    }));
    const path = resource+'/'+input.id;
    const current = await call(path);
    if (current.error) return current;
    const retained = pick(current,keys);
    return view(await call(path,'PUT',{revision:input.revision,data:merge(retained,input.data)}));
  }
  switch (name.slice(prefix.length)) {
    case 'list_subscriptions': return list('subscriptions',subscriptionView);
    case 'get_subscription': return subscriptionView(await call('subscriptions/'+input.id));
    case 'list_refund_cases': return list('cases',refundView);
    case 'get_recurring_expenses_summary': return filterSummary(await call('summary'));
    case 'list_financial_alerts': return list('alerts',row => pick(row,['subscription_id','kind','due_on','offset_days','severity']));
    case 'list_upcoming_renewals': {
      const settings = await settingsFor(db,identity.account);
      const from = localDay(now,settings.timeZone);
      const result = await call(`calendar?from=${from}&to=${addDays(from,input.days ?? 30)}`);
      return result.error ? result : paginate(result.items!.filter(event => event.kind === 'renewal')
        .map(event => ({...event,amount:money(event.amount)})),input.offset);
    }
    case 'get_subscription_history': {
      const record = await call('subscriptions/'+input.id);
      if (record.error) return record;
      return list('ledger?subscriptionId='+input.id,item => ({
        ...pick(item,['id','kind','occurredAt']),amount:money(item.amount),previousAmount:money(item.previousAmount),
      }));
    }
    case 'create_subscription': return writeRecord('subscriptions',[],subscriptionView,'POST');
    case 'update_subscription': return writeRecord('subscriptions',[
      ...Object.keys(subscriptionFields),'logo','logoImage','provider','email','anchorDay','startedOn',
      'paymentLast4','managementUrl','cancellationUrl','source','confidence','notes','documents','offsets',
    ],subscriptionView,'PUT');
    case 'create_refund_case': return writeRecord('cases',[],refundView,'POST');
    case 'update_refund_case': return writeRecord('cases',[
      ...Object.keys(caseFields),'reason','references','communications','documents','request','response',
    ],refundView,'PUT');
    case 'register_unexpected_charge': {
      const item = await call('ledger','POST',{id:input.id,subscriptionId:input.subscriptionId,
        data:{kind:'unexpected_charge',amount:input.amount,occurredAt:input.chargedAt}});
      return item.error ? item : {...pick(item,['id','kind','subscription_id','occurredAt']),amount:money(item.amount)};
    }
  }
}
