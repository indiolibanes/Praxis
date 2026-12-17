#!/usr/bin/env node
import readline from 'node:readline';
import { createPraxisTools, toolDefinitions } from './tools.mjs';
import type { ServiceEnvironment } from './tools.mjs';

// Credentials are loaded only from the host's environment, never from MCP input.
let tools;
try { tools = createPraxisTools(process.env as ServiceEnvironment); }
catch { process.stderr.write('Praxis MCP service authentication is not configured.\n'); process.exit(1); }
const lines = readline.createInterface({input:process.stdin,crlfDelay:Infinity});
const reply = (value: object) => process.stdout.write(JSON.stringify(value) + '\n');
const supported = ['2025-11-25','2025-06-18','2025-03-26'];
for await (const line of lines) {
  if (Buffer.byteLength(line,'utf8') > 131072) { reply({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Request too large'}}); continue; }
  let call: {
    jsonrpc?: unknown; method?: unknown; id?: unknown;
    params?: { protocolVersion?: unknown; name?: unknown; arguments?: unknown };
  } | null;
  try { call=JSON.parse(line); } catch { reply({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}}); continue; }
  if (!call || Array.isArray(call) || call.jsonrpc !== '2.0' || typeof call.method !== 'string') {
    reply({jsonrpc:'2.0',id:call?.id ?? null,error:{code:-32600,message:'Invalid request'}}); continue;
  }
  if (!Object.hasOwn(call,'id')) continue;
  if (!(typeof call.id === 'string' && call.id.length <= 160) && !Number.isSafeInteger(call.id)) {
    reply({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request ID'}}); continue;
  }
  let result;
  if (call.method === 'initialize') {
    const version = call.params?.protocolVersion;
    if (typeof version !== 'string') { reply({jsonrpc:'2.0',id:call.id,error:{code:-32602,message:'Invalid initialization'}}); continue; }
    result={protocolVersion:supported.includes(version)?version:supported[0],capabilities:{tools:{listChanged:false}},serverInfo:{name:'praxis-curator',version:'0.1.0'}};
  } else if (call.method === 'ping') result={};
  else if (call.method === 'tools/list') result={tools:toolDefinitions};
  else if (call.method === 'tools/call') result=await tools.call(call.params?.name,call.params?.arguments ?? {});
  else { reply({jsonrpc:'2.0',id:call.id,error:{code:-32601,message:'Method not found'}}); continue; }
  reply({jsonrpc:'2.0',id:call.id,result});
}
